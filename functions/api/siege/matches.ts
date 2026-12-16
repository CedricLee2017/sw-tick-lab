import type { Env } from "../../../server/env";
import { bad, json, sameOrigin } from "../../../server/http";
import { currentUser } from "../../../server/auth";
import { normalizeMatchList, siegeUploader } from "../../../server/siege";
import {
  normalizeMatchSummary,
  siegeGuildKey,
  siegeMatchKey,
  type SiegeMatchGuild,
  type SiegeMatchSummary,
} from "../../../src/lib/siegeBattleCore";

const MAX_BODY = 600_000;
const MAX_BATCH = 100;

interface MatchRow {
  match_uid: string;
  siege_id: number;
  match_id: number;
  season: number | null;
  start_time: number;
  end_time: number;
  my_guild_id: number | null;
  my_guild_name: string | null;
  guilds_json: string;
}

/** guild_keys 用 `|id|name|` 形式存，讓不同大小寫 / 零寬字元的公會名也能比對。 */
function guildKeys(guilds: SiegeMatchGuild[]): string {
  const keys = new Set<string>();
  for (const guild of guilds) {
    if (guild.id) keys.add(String(guild.id));
    const name = siegeGuildKey(guild.name).replace(/\|/g, " ");
    if (name) keys.add(name);
  }
  return `|${[...keys].join("|")}|`;
}

function rowToMatch(row: MatchRow): SiegeMatchSummary | null {
  let guilds: unknown;
  try {
    guilds = JSON.parse(row.guilds_json);
  } catch {
    return null;
  }
  return normalizeMatchSummary({
    matchId: row.match_id,
    siegeId: row.siege_id,
    season: row.season ?? undefined,
    start: row.start_time || undefined,
    end: row.end_time || undefined,
    myGuildId: row.my_guild_id ?? undefined,
    myGuildName: row.my_guild_name ?? undefined,
    guilds,
  });
}

/** 公會資料是不是同一筆（id 優先，沒有 id 時比對正規化後的名稱）。 */
function sameGuild(a: SiegeMatchGuild, b: SiegeMatchGuild): boolean {
  if (a.id && b.id) return a.id === b.id;
  const name = siegeGuildKey(a.name);
  return Boolean(name) && name === siegeGuildKey(b.name);
}

/**
 * 保留舊資料裡的賽季獎牌；遊戲只會給「自己公會」的 guildsiege_score_var，
 * 而上傳的對局摘要不一定帶著它，直接覆蓋會把獎牌洗掉。
 */
function mergeMatchMedals(guilds: SiegeMatchGuild[], old: unknown): SiegeMatchGuild[] {
  const previous = Array.isArray(old) ? (old as SiegeMatchGuild[]) : [];
  if (previous.length === 0) return guilds;
  return guilds.map((guild) => {
    if (guild.medal != null) return guild;
    const found = previous.find((item) => sameGuild(item, guild));
    // 舊資料沒有 medal 標記，裡面的 increment 是 match_score_increment，不能沿用
    if (!found || found.medal == null) return guild;
    return { ...guild, increment: found.medal, medal: found.medal };
  });
}

/**
 * GET /api/siege/matches?scope=mine|guild&guild=公會名稱&limit=400
 * 回傳賽季記錄 / 對局摘要；即使該場還沒有任何戰報，也能顯示三方公會與名次。
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await currentUser(request, env);
  if (!user) return bad(401, "請先登入");

  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") === "guild" ? "guild" : "mine";
  const guild = (url.searchParams.get("guild") ?? "").trim().slice(0, 80);
  const rawLimit = Number(url.searchParams.get("limit") ?? 400);
  const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, Math.floor(rawLimit))) : 400;

  try {
    let where = "user_id = ?1";
    let binds: unknown[] = [user.id];
    let allowedGuild = "";

    if (scope === "guild") {
      if (guild) {
        const key = `%|${siegeGuildKey(guild).replace(/\|/g, " ")}|%`;
        // 只有自己上傳過的公會（或存檔公會名稱相符）才允許看同公會成員的紀錄
        const owns = await env.DB.prepare(
          `SELECT 1 AS ok FROM siege_battles
           WHERE user_id = ?1 AND (guild_name = ?2 OR opp_guild_name = ?2) LIMIT 1`,
        )
          .bind(user.id, guild)
          .first<{ ok: number }>();
        const ownsMatches = owns
          ? null
          : await env.DB.prepare(
              `SELECT 1 AS ok FROM siege_matches
               WHERE user_id = ?1 AND guild_keys LIKE ?2 LIMIT 1`,
            )
              .bind(user.id, key)
              .first<{ ok: number }>();
        if (owns?.ok || ownsMatches?.ok) {
          allowedGuild = guild;
          where = "guild_keys LIKE ?1";
          binds = [key];
        } else {
          const saved = await env.DB.prepare(
            `SELECT 1 AS ok FROM uploads WHERE user_id = ?1 AND guild = ?2 AND deleted_at IS NULL LIMIT 1`,
          )
            .bind(user.id, guild)
            .first<{ ok: number }>();
          if (saved?.ok) {
            allowedGuild = guild;
            where = "guild_keys LIKE ?1";
            binds = [key];
          }
        }
      }

      if (!allowedGuild) {
        // 沒有指定公會時：用自己上傳過的公會 id / 名稱，讓同公會成員的上傳也能看到
        where = `(user_id = ?1
                  OR my_guild_id IN (
                    SELECT DISTINCT guild_id FROM siege_battles
                    WHERE user_id = ?1 AND guild_id IS NOT NULL AND guild_id <> 0
                  )
                  OR my_guild_name IN (
                    SELECT DISTINCT guild_name FROM siege_battles
                    WHERE user_id = ?1 AND guild_name IS NOT NULL AND guild_name <> ''
                  )
                  OR my_guild_id IN (
                    SELECT DISTINCT my_guild_id FROM siege_matches
                    WHERE user_id = ?1 AND my_guild_id IS NOT NULL AND my_guild_id <> 0
                  )
                  OR my_guild_name IN (
                    SELECT DISTINCT my_guild_name FROM siege_matches
                    WHERE user_id = ?1 AND my_guild_name IS NOT NULL AND my_guild_name <> ''
                  ))`;
        binds = [user.id];
      }
    }

    const rows = await env.DB.prepare(
      `SELECT match_uid, siege_id, match_id, season, start_time, end_time,
              my_guild_id, my_guild_name, guilds_json
       FROM siege_matches
       WHERE ${where}
       ORDER BY end_time DESC, updated_at DESC
       LIMIT ?${binds.length + 1}`,
    )
      .bind(...binds, limit)
      .all<MatchRow>();

    const matches = (rows.results ?? [])
      .map(rowToMatch)
      .filter((match): match is SiegeMatchSummary => Boolean(match));
    return json({ matches, scope, guild: allowedGuild });
  } catch (err) {
    console.error("list siege matches failed", err instanceof Error ? err.message : err);
    return bad(502, "讀取據點戰對局失敗");
  }
};

/**
 * POST /api/siege/matches
 * 接受 SWEX 外掛（Bearer token）或網站登入 cookie。
 * Body：`{ matches: [...] }`；同一場重複上傳時更新分數 / 獎牌。
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");

  const uploader = await siegeUploader(request, env);
  if (!uploader) return bad(401, "上傳金鑰無效或尚未登入");

  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > MAX_BODY) return bad(413, "本次上傳資料過大");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad(400, "不是有效的 JSON");
  }

  const matches = normalizeMatchList(body);
  if (matches.length === 0) return bad(400, "沒有有效的對局資料（需要至少兩個公會）");
  if (matches.length > MAX_BATCH) return bad(413, `一次最多 ${MAX_BATCH} 場對局`);

  const now = Math.floor(Date.now() / 1000);
  const matchKeys = matches.map((match) => siegeMatchKey(match));

  // 先讀回舊資料：獎牌只在上傳賽季紀錄（GetGuildSiegeMatchLog）時才會帶到，
  // 之後的摘要上傳若沒有獎牌，不能把它蓋掉。
  const previous = new Map<string, unknown>();
  try {
    const placeholders = matchKeys.map((_, index) => `?${index + 2}`).join(", ");
    const rows = await env.DB.prepare(
      `SELECT match_uid, guilds_json FROM siege_matches
       WHERE user_id = ?1 AND match_uid IN (${placeholders})`,
    )
      .bind(uploader.userId, ...matchKeys)
      .all<{ match_uid: string; guilds_json: string }>();
    for (const row of rows.results ?? []) {
      try {
        previous.set(row.match_uid, JSON.parse(row.guilds_json));
      } catch {
        /* 舊資料格式壞掉就忽略，用新上傳的為準 */
      }
    }
  } catch (err) {
    console.error("load siege match medals failed", err instanceof Error ? err.message : err);
  }

  const statements = matches.map((match) => {
    const key = siegeMatchKey(match);
    const guilds = mergeMatchMedals(match.guilds, previous.get(key));
    return env.DB.prepare(
      `INSERT INTO siege_matches
        (match_uid, user_id, siege_id, match_id, season, start_time, end_time,
         my_guild_id, my_guild_name, guilds_json, guild_keys, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
       ON CONFLICT(user_id, match_uid) DO UPDATE SET
         siege_id = CASE WHEN excluded.siege_id > 0 THEN excluded.siege_id ELSE siege_matches.siege_id END,
         match_id = CASE WHEN excluded.match_id > 0 THEN excluded.match_id ELSE siege_matches.match_id END,
         season = COALESCE(excluded.season, siege_matches.season),
         start_time = CASE WHEN excluded.start_time > 0 THEN excluded.start_time ELSE siege_matches.start_time END,
         end_time = CASE WHEN excluded.end_time > 0 THEN excluded.end_time ELSE siege_matches.end_time END,
         my_guild_id = COALESCE(excluded.my_guild_id, siege_matches.my_guild_id),
         my_guild_name = COALESCE(excluded.my_guild_name, siege_matches.my_guild_name),
         guilds_json = excluded.guilds_json,
         guild_keys = excluded.guild_keys,
         updated_at = excluded.updated_at`,
    ).bind(
      key,
      uploader.userId,
      match.siegeId || 0,
      match.matchId || 0,
      match.season ?? null,
      match.start || 0,
      match.end || match.start || 0,
      match.myGuildId || null,
      match.myGuildName || null,
      JSON.stringify(guilds),
      guildKeys(guilds),
      now,
      now,
    );
  });

  try {
    let saved = 0;
    for (let i = 0; i < statements.length; i += 25) {
      const results = await env.DB.batch(statements.slice(i, i + 25));
      for (const result of results) {
        saved += Number((result.meta as { changes?: number } | undefined)?.changes ?? 0);
      }
    }
    return json({ ok: true, received: matches.length, saved });
  } catch (err) {
    console.error("save siege matches failed", err instanceof Error ? err.message : err);
    return bad(502, "儲存據點戰對局失敗，請稍後再試");
  }
};

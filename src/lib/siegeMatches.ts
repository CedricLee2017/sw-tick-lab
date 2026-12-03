/** 據點戰「對局」分組：以 match_id / siege_id、對手公會、賽季整理戰報。 */
import type { SiegeBattle, SiegeMatchGuild } from "./siegeBattleCore";

export interface SiegeSeasonRange {
  /** 遊戲的 season_number（例如第 23 季） */
  number: number;
  /** Unix 秒，來自 GetGuildSiegeStatusInfo.season_begin_time */
  begin: number;
  /** Unix 秒，來自 GetGuildSiegeStatusInfo.season_end_time */
  end: number;
}

/**
 * 遊戲只會回傳目前的賽季；這裡保存已知的賽季範圍。
 * 換季時把新的 season_number / begin / end 加進來即可，舊賽季資料會自動對應。
 */
export const SIEGE_SEASONS: SiegeSeasonRange[] = [
  { number: 23, begin: 1796007600, end: 1803653999 },
];

export function siegeSeasonOf(time: number): number | null {
  if (!time) return null;
  return SIEGE_SEASONS.find((season) => time >= season.begin && time <= season.end)?.number ?? null;
}

export function siegeSeasonLabel(time: number): string {
  const season = siegeSeasonOf(time);
  return season ? `第${season}季` : "賽季 —";
}

/** 去掉零寬字元 / 多餘空白，只用來比對公會名稱，顯示仍保留原名。 */
export function normalizeGuildName(name: string | null | undefined): string {
  return (name ?? "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export type SiegeSide = "offense" | "defense" | "unknown";

/** 判斷這筆戰報是我方進攻、我方防守，還是無法判斷（例如手動匯入的舊資料）。 */
export function siegeSideOf(battle: SiegeBattle, myGuild: string): SiegeSide {
  const mine = normalizeGuildName(myGuild);
  if (mine) {
    if (normalizeGuildName(battle.guildName) === mine) return "offense";
    if (normalizeGuildName(battle.oppGuildName) === mine) return "defense";
  }
  // 沒有存檔公會名稱時的後備：外掛的觀察防守紀錄是 SiegeObserver
  if (battle.battleType === "SiegeObserver") return "defense";
  return mine ? "unknown" : "offense";
}

export interface SiegeMatchOpponent {
  id: number;
  name: string;
}

export interface SiegeMatch {
  key: string;
  siegeId: number;
  matchId: number;
  start: number;
  end: number;
  season: number | null;
  /** 這場對局遇到的對手公會（通常兩個；用 guild_id 區分同名公會） */
  opponents: SiegeMatchOpponent[];
  /** 三方對局的完整公會與分數（沒有 match 資訊時為空） */
  guilds: SiegeMatchGuild[];
  /** 我在這場對局的名次（1 / 2 / 3；未知為 null） */
  ourRank: number | null;
  battles: SiegeBattle[];
  offense: number;
  defense: number;
  wins: number;
  losses: number;
}

/** 同名但不同 guild_id 的公會（例如本會 / 分會）加上 id 方便分辨。 */
export function siegeOpponentLabel(opponents: SiegeMatchOpponent[]): string {
  const counts = new Map<string, number>();
  for (const opponent of opponents) {
    const key = normalizeGuildName(opponent.name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return opponents
    .map((opponent) => {
      const key = normalizeGuildName(opponent.name);
      return (counts.get(key) ?? 0) > 1 && opponent.id ? `${opponent.name} (#${opponent.id})` : opponent.name;
    })
    .join(" / ");
}

/** battleKey 由外掛寫成 `siege_id:match_id:log_id:base`；舊格式沒有 match 時回傳 0。 */
export function parseSiegeMatchKey(battleKey: string): { siegeId: number; matchId: number } {
  const parts = (battleKey || "").split(":");
  if (parts.length >= 2 && /^\d{8,}$/.test(parts[0]) && /^\d{8,}$/.test(parts[1])) {
    return { siegeId: Number(parts[0]), matchId: Number(parts[1]) };
  }
  return { siegeId: 0, matchId: 0 };
}

function dayKey(time: number): string {
  const date = new Date(time * 1000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 把戰報依 match_id 分組；沒有 match_id 的舊資料用日期 + 雙方公會當後備 key。 */
export function buildSiegeMatches(battles: SiegeBattle[], myGuild: string): SiegeMatch[] {
  const map = new Map<string, SiegeMatch>();

  for (const battle of battles) {
    const { siegeId, matchId } = parseSiegeMatchKey(battle.battleKey);
    const side = siegeSideOf(battle, myGuild);
    const other = side === "defense" ? battle.guildName : battle.oppGuildName;
    const otherId = side === "defense" ? battle.guildId : battle.oppGuildId;
    const fallback = `d:${dayKey(battle.time || 0)}:${[
      normalizeGuildName(battle.guildName),
      normalizeGuildName(battle.oppGuildName),
    ]
      .sort()
      .join("|")}`;
    const key = matchId ? `m:${matchId}` : fallback;

    let match = map.get(key);
    if (!match) {
      match = {
        key,
        siegeId,
        matchId,
        start: battle.time || 0,
        end: battle.time || 0,
        season: null,
        opponents: [],
        guilds: [],
        ourRank: null,
        battles: [],
        offense: 0,
        defense: 0,
        wins: 0,
        losses: 0,
      };
      map.set(key, match);
    }

    match.battles.push(battle);
    if (battle.time) {
      match.start = match.start ? Math.min(match.start, battle.time) : battle.time;
      match.end = Math.max(match.end, battle.time);
    }
    if (!match.siegeId && siegeId) match.siegeId = siegeId;
    if (!match.matchId && matchId) match.matchId = matchId;

    if (battle.match && match.guilds.length === 0) {
      match.guilds = battle.match.guilds
        .map((guild) => ({ ...guild }))
        .sort(
          (a, b) =>
            (b.score ?? 0) - (a.score ?? 0) ||
            (a.pos ?? 0) - (b.pos ?? 0) ||
            a.name.localeCompare(b.name),
        );
      if (battle.match.season) match.season = battle.match.season;
      if (!match.matchId && battle.match.matchId) match.matchId = battle.match.matchId;
      if (!match.siegeId && battle.match.siegeId) match.siegeId = battle.match.siegeId;
    }

    const name = (other || "").trim();
    if (name) {
      const exists = match.opponents.some((item) =>
        otherId && item.id ? item.id === otherId : normalizeGuildName(item.name) === normalizeGuildName(name),
      );
      if (!exists) match.opponents.push({ id: otherId, name });
    }

    if (side === "defense") match.defense += 1;
    else match.offense += 1;
    if (battle.win) match.wins += 1;
    else match.losses += 1;
  }

  for (const match of map.values()) {
    if (!match.season) match.season = siegeSeasonOf(match.end || match.start);
    const mine = normalizeGuildName(myGuild);
    if (match.guilds.length >= 2) {
      const index = mine
        ? match.guilds.findIndex((guild) => normalizeGuildName(guild.name) === mine)
        : -1;
      if (index >= 0) {
        match.ourRank = index + 1;
        match.opponents = match.guilds
          .filter((_, i) => i !== index)
          .map((guild) => ({ id: guild.id, name: guild.name }));
      }
    }
    if (match.opponents.length === 0 || match.guilds.length === 0) {
      match.opponents.sort((a, b) => a.name.localeCompare(b.name));
    }
    match.battles.sort((a, b) => (b.time || 0) - (a.time || 0));
  }

  return [...map.values()].sort((a, b) => (b.end || 0) - (a.end || 0));
}

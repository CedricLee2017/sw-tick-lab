/** 據點戰「對局」分組：以 match_id / siege_id、對手公會、賽季整理戰報。 */
import {
  siegeGuildKey,
  siegeMatchKey,
  type SiegeBattle,
  type SiegeMatchGuild,
  type SiegeMatchInfo,
  type SiegeMatchSummary,
} from "./siegeBattleCore";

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
export const normalizeGuildName = siegeGuildKey;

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

/**
 * 從我方角度判斷這筆戰報是贏還是輸。
 * `battle.win` 一律是「進攻方勝利」，所以防守紀錄要反過來看。
 */
export function siegeWinOf(battle: SiegeBattle, myGuild: string): boolean {
  return siegeSideOf(battle, myGuild) === "defense" ? !battle.win : battle.win;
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
  /** 上傳者所屬公會 id（來自對局摘要；用來判斷我方名次） */
  myGuildId: number | null;
  /** 我在這場對局的名次（1 / 2 / 3；未知為 null） */
  ourRank: number | null;
  /** 我方這場的賽季獎牌增減（match_score_increment，例如 +13；未知為 null） */
  increment: number | null;
  /** 是否有對局摘要（三方公會 / 分數）；false 表示只有戰報、沒有賽季記錄 */
  hasSummary: boolean;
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

/** 對局是否還在進行中（賽程結束時間還沒到）。進行中的名次 / 獎牌只是暫定值，不顯示。 */
export function siegeMatchLive(match: { end: number }, now = Math.floor(Date.now() / 1000)): boolean {
  return Boolean(match.end) && match.end > now;
}

/** 三方公會依分數排序（分數相同時用 pos_id、名稱）；第 1 個就是第 1 名。 */
function sortGuilds(guilds: SiegeMatchGuild[]): SiegeMatchGuild[] {
  return [...guilds].sort(
    (a, b) =>
      (b.score ?? 0) - (a.score ?? 0) ||
      (a.pos ?? 0) - (b.pos ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

/** 兩筆公會資料是不是同一個公會（id 優先，沒有 id 時比名稱）。 */
function sameGuild(a: SiegeMatchGuild, b: SiegeMatchGuild): boolean {
  if (a.id && b.id) return a.id === b.id;
  const name = normalizeGuildName(a.name);
  return Boolean(name) && name === normalizeGuildName(b.name);
}

/**
 * 把舊資料裡的賽季獎牌補到新資料上。
 * 遊戲只有結算封包會給獎牌，摘要 / 戰報都不一定帶著，所以換掉 guilds 時不能直接丟掉。
 */
function inheritMedals(guilds: SiegeMatchGuild[], previous: SiegeMatchGuild[]): SiegeMatchGuild[] {
  if (previous.length === 0) return guilds;
  return guilds.map((guild) => {
    if (guild.increment != null) return guild;
    const old = previous.find((item) => sameGuild(item, guild));
    if (!old || old.increment == null) return guild;
    return { ...guild, increment: old.increment, medal: old.medal ?? old.increment };
  });
}

/**
 * 判斷兩筆對局是不是同一場：
 * - match_id 相同 → 同一場
 * - 否則要求：同一個 siege（都有值時）、至少兩個公會相同、時間區間重疊
 * 同一個三方公會不可能在同一時間打兩場不同的對局，所以這樣判斷是安全的；
 * 同一組合的公會隔一週再遇到時，時間區間不會重疊，仍會保留成兩場。
 */
function sameSiegeMatch(a: SiegeMatch, b: SiegeMatch): boolean {
  if (a.matchId && b.matchId && a.matchId === b.matchId) return true;
  if (a.siegeId && b.siegeId && a.siegeId !== b.siegeId) return false;
  if (a.guilds.length < 2 || b.guilds.length < 2) return false;
  let common = 0;
  for (const guild of a.guilds) {
    if (b.guilds.some((other) => sameGuild(guild, other))) common += 1;
  }
  if (common < 2) return false;
  if (!a.start || !a.end || !b.start || !b.end) return false;
  return a.start < b.end && b.start < a.end;
}

/** 把 source 併進 target（保留有戰報 / 有 match_id 的那一邊當主體）。 */
function mergeIntoMatch(target: SiegeMatch, source: SiegeMatch): void {
  target.battles.push(...source.battles);
  if (!target.matchId && source.matchId) target.matchId = source.matchId;
  if (!target.siegeId && source.siegeId) target.siegeId = source.siegeId;
  if (!target.myGuildId && source.myGuildId) target.myGuildId = source.myGuildId;
  if (!target.season && source.season) target.season = source.season;
  if (source.hasSummary && (!target.hasSummary || target.guilds.length === 0)) {
    target.guilds = source.guilds;
  }
  // 只有結算封包有獎牌；兩邊都有 guilds 時，把來源的獎牌補到缺少的那邊
  if (source.guilds.length > 0) target.guilds = inheritMedals(target.guilds, source.guilds);
  const starts = [target.start, source.start].filter((time) => time > 0);
  const ends = [target.end, source.end].filter((time) => time > 0);
  if (starts.length) target.start = Math.min(...starts);
  if (ends.length) target.end = Math.max(...ends);
}

/** 合併同一場對局的重複紀錄（不同來源可能只有其中一邊有 match_id）。 */
function mergeRelatedMatches(matches: SiegeMatch[]): SiegeMatch[] {
  const removed = new Set<SiegeMatch>();
  for (let i = 0; i < matches.length; i += 1) {
    const first = matches[i];
    if (removed.has(first)) continue;
    for (let j = i + 1; j < matches.length; j += 1) {
      const other = matches[j];
      if (removed.has(other) || !sameSiegeMatch(first, other)) continue;
      const target = first.battles.length >= other.battles.length || (first.matchId && !other.matchId) ? first : other;
      const source = target === first ? other : first;
      mergeIntoMatch(target, source);
      removed.add(source);
      if (target !== first) break;
    }
  }
  return matches.filter((match) => !removed.has(match));
}

/**
 * 把戰報與賽季記錄的對局摘要合併成對局列表。
 * 摘要先建立對局（即使 0 場戰報），戰報再用同一個 `m:<matchId>` key 補進去。
 */
export function buildSiegeMatches(
  battles: SiegeBattle[],
  myGuild: string,
  summaries: SiegeMatchSummary[] = [],
): SiegeMatch[] {
  const map = new Map<string, SiegeMatch>();

  const emptyMatch = (key: string): SiegeMatch => ({
    key,
    siegeId: 0,
    matchId: 0,
    start: 0,
    end: 0,
    season: null,
    opponents: [],
    guilds: [],
    myGuildId: null,
    ourRank: null,
    increment: null,
    hasSummary: false,
    battles: [],
    offense: 0,
    defense: 0,
    wins: 0,
    losses: 0,
  });

  /** 把對局資訊（三方公會 / 分數 / 時間）套到對局上；摘要優先，戰報只補空缺。 */
  const applyInfo = (match: SiegeMatch, info: SiegeMatchInfo, overwrite: boolean) => {
    const guilds = sortGuilds(info.guilds.map((guild) => ({ ...guild })));
    if (overwrite || match.guilds.length === 0) match.guilds = inheritMedals(guilds, match.guilds);
    if (guilds.length >= 2) match.hasSummary = true;
    const myGuildId = (info as SiegeMatchSummary).myGuildId;
    if (myGuildId) match.myGuildId = myGuildId;
    if (info.season) match.season = info.season;
    if (!match.matchId && info.matchId) match.matchId = info.matchId;
    if (!match.siegeId && info.siegeId) match.siegeId = info.siegeId;
    if (info.start) match.start = overwrite || !match.start ? info.start : Math.min(match.start, info.start);
    if (info.end) match.end = overwrite || !match.end ? info.end : Math.max(match.end, info.end);
  };

  for (const summary of summaries) {
    if (!summary || summary.guilds.length < 2) continue;
    const key = siegeMatchKey(summary);
    let match = map.get(key);
    if (!match) {
      match = emptyMatch(key);
      map.set(key, match);
    }
    applyInfo(match, summary, true);
  }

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
      match = emptyMatch(key);
      map.set(key, match);
    }

    match.battles.push(battle);
    if (battle.time) {
      match.start = match.start ? Math.min(match.start, battle.time) : battle.time;
      match.end = Math.max(match.end, battle.time);
    }
    if (!match.siegeId && siegeId) match.siegeId = siegeId;
    if (!match.matchId && matchId) match.matchId = matchId;

    if (battle.match) applyInfo(match, battle.match, false);

    const name = (other || "").trim();
    if (name) {
      const exists = match.opponents.some((item) =>
        otherId && item.id ? item.id === otherId : normalizeGuildName(item.name) === normalizeGuildName(name),
      );
      if (!exists) match.opponents.push({ id: otherId, name });
    }

    if (side === "defense") match.defense += 1;
    else match.offense += 1;
    if (siegeWinOf(battle, myGuild)) match.wins += 1;
    else match.losses += 1;
  }

  const merged = mergeRelatedMatches([...map.values()]);

  for (const match of merged) {
    // 合併不同來源後重新計算場次，避免同一筆戰報被算兩次
    const seen = new Set<string>();
    match.battles = match.battles.filter((battle) => {
      if (seen.has(battle.uid)) return false;
      seen.add(battle.uid);
      return true;
    });
    match.offense = 0;
    match.defense = 0;
    match.wins = 0;
    match.losses = 0;
    for (const battle of match.battles) {
      if (siegeSideOf(battle, myGuild) === "defense") match.defense += 1;
      else match.offense += 1;
      if (siegeWinOf(battle, myGuild)) match.wins += 1;
      else match.losses += 1;
    }
    if (match.guilds.length > 0) match.guilds = sortGuilds(match.guilds);
    if (!match.season) match.season = siegeSeasonOf(match.end || match.start);
    const mine = normalizeGuildName(myGuild);
    let myIndex = mine
      ? match.guilds.findIndex((guild) => normalizeGuildName(guild.name) === mine)
      : -1;
    // 對局摘要會帶上傳者公會 id（同公會名稱可能有多個分會，用 id 最準）
    if (myIndex < 0 && match.myGuildId) {
      myIndex = match.guilds.findIndex((guild) => guild.id === match.myGuildId);
    }
    if (myIndex >= 0) {
      match.ourRank = myIndex + 1;
      match.increment = match.guilds[myIndex].increment ?? null;
      match.opponents = match.guilds
        .filter((_, i) => i !== myIndex)
        .map((guild) => ({ id: guild.id, name: guild.name }));
    } else if (match.guilds.length >= 2 && match.opponents.length > 0) {
      // 遊戲封包不一定有賽季記錄的公會名稱；用對手列表反推我方位置
      const opponentKeys = new Set(match.opponents.map((item) => normalizeGuildName(item.name)));
      myIndex = match.guilds.findIndex((guild) => !opponentKeys.has(normalizeGuildName(guild.name)));
      if (myIndex >= 0) {
        match.ourRank = myIndex + 1;
        match.increment = match.guilds[myIndex].increment ?? null;
      }
    }
    if (match.opponents.length === 0 && match.guilds.length >= 2 && myIndex >= 0) {
      match.opponents = match.guilds
        .filter((_, i) => i !== myIndex)
        .map((guild) => ({ id: guild.id, name: guild.name }));
    }
    if (match.opponents.length === 0 || match.guilds.length === 0) {
      match.opponents.sort((a, b) => a.name.localeCompare(b.name));
    }
    if (!match.start) match.start = match.end;
    if (!match.end) match.end = match.start;
    match.battles.sort((a, b) => (b.time || 0) - (a.time || 0));
  }

  return merged.sort((a, b) => (b.end || 0) - (a.end || 0));
}

/** 對局詳情的成員身分：防守紀錄的 wizard 是對手、oppWizard 才是我方。 */
export function siegeMemberOf(
  battle: SiegeBattle,
  side: SiegeSide,
  mine: boolean,
): { key: string; name: string } {
  const ours = side !== "defense";
  const useWizard = mine === ours;
  const id = useWizard ? battle.wizardId : battle.oppWizardId;
  const name = (useWizard ? battle.wizardName : battle.oppWizardName) || (id ? `#${id}` : "");
  const key = id ? `id:${id}` : name ? `name:${name}` : "";
  return { key, name };
}

/** 對局詳情的成員篩選選項（只列出這場對局實際出現過的成員）。 */
export function siegeMemberOptions(
  battles: SiegeBattle[],
  myGuild: string,
  mine: boolean,
): Array<{ value: string; label: string }> {
  const map = new Map<string, string>();
  for (const battle of battles) {
    const { key, name } = siegeMemberOf(battle, siegeSideOf(battle, myGuild), mine);
    if (!key) continue;
    map.set(key, name);
  }
  return [...map.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** 對局詳情的魔靈篩選選項（雙方隊伍出現過的魔靈 id，名稱由前端對應）。 */
export function siegeMonsterIds(battles: SiegeBattle[]): number[] {
  const ids = new Set<number>();
  for (const battle of battles) {
    for (const id of [...battle.counter, ...battle.defense]) {
      if (id) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

export interface SiegeBattleFilter {
  /** 我方視角的分頁；"all" 表示不限制 */
  side?: SiegeSide | "all";
  /** siegeMemberOptions(..., true) 的值；"all" / 空字串表示不限制 */
  member?: string;
  /** siegeMemberOptions(..., false) 的值；"all" / 空字串表示不限制 */
  oppMember?: string;
  /** 只看隊伍（進攻隊或防守隊）含有這隻魔靈的紀錄；0 表示不限制 */
  monsterId?: number;
}

/** 依分頁與成員 / 魔靈條件篩選戰報（條件之間是 AND）。 */
export function siegeFilterBattles(
  battles: SiegeBattle[],
  myGuild: string,
  filter: SiegeBattleFilter = {},
): SiegeBattle[] {
  const side = filter.side ?? "all";
  const member = filter.member && filter.member !== "all" ? filter.member : "";
  const oppMember = filter.oppMember && filter.oppMember !== "all" ? filter.oppMember : "";
  const monsterId = filter.monsterId ?? 0;
  if (side === "all" && !member && !oppMember && !monsterId) return battles;
  return battles.filter((battle) => {
    const battleSide = siegeSideOf(battle, myGuild);
    if (side !== "all" && battleSide !== side) return false;
    if (member && siegeMemberOf(battle, battleSide, true).key !== member) return false;
    if (oppMember && siegeMemberOf(battle, battleSide, false).key !== oppMember) return false;
    if (monsterId && !battle.counter.includes(monsterId) && !battle.defense.includes(monsterId)) return false;
    return true;
  });
}

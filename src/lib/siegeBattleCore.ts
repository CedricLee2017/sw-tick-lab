/**
 * 據點戰對戰紀錄的共用型別與正規化。
 *
 * 這個檔案同時被前端、Cloudflare Pages Functions 與 SWEX 外掛使用，
 * 所以只能放純 JS / 型別，不要 import 任何瀏覽器或 Node 專屬 API。
 */

/** 進攻隊其中一隻魔靈的配置快照（unit 是原始 SWEX unit 物件，含 runes / artifacts） */
export interface SiegeBuildUnit {
  master: number;
  /** 同一個 master id 在帳號裡有幾個副本（戰鬥紀錄只有 master id，無法分辨是哪一隻） */
  copies?: number;
  ambiguous?: boolean;
  unit: unknown;
}

export type SiegeBuildSource =
  | "login"
  | "save"
  | "attack-view"
  | "defense-view"
  | "battle-start"
  | "test-deck"
  | "unit-view";

export interface SiegeBuildSnapshot {
  /** 快照時間（Unix 秒；登入 / 存檔 / 封包時間） */
  capturedAt: number;
  source: SiegeBuildSource;
  units: SiegeBuildUnit[];
}

export interface SiegeMatchGuild {
  id: number;
  name: string;
  /** 這場對局的公會分數；用來排第 1 / 2 / 3 名 */
  score?: number;
  /** 遊戲回傳的 pos_id（1 / 2 / 3） */
  pos?: number;
  rating?: number;
  /**
   * 這場對局結束後的賽季獎牌增減（例如 +8）。
   * 只來自外掛標記的 `medal`（guildsiege_score_var）；舊資料的 `increment` 是
   * `match_score_increment`（對局內分數增量），不能拿來當獎牌。
   */
  increment?: number;
  /** 獎牌來源標記：有這個欄位才代表 increment 是真正的賽季積分增減 */
  medal?: number;
}

/** GetGuildSiegeBattleLog 的 guild_info_list：三方對局的三個公會與分數 */
export interface SiegeMatchInfo {
  matchId: number;
  siegeId: number;
  season?: number;
  guilds: SiegeMatchGuild[];
  /** 對局開始時間（Unix 秒；MatchupInfo.match_start_time） */
  start?: number;
  /** 對局預計 / 實際結束時間（Unix 秒；MatchupInfo.match_finish_time） */
  end?: number;
}

/**
 * 賽季記錄 / 目前對局摘要（來自 GetGuildSiegeMatchupInfo、
 * GetGuildSiegeMatchupInfoForFinished），即使還沒有任何戰報也能顯示對局。
 */
export interface SiegeMatchSummary extends SiegeMatchInfo {
  /** 上傳者所屬公會（用來判斷我方名次與篩選同公會） */
  myGuildId?: number;
  myGuildName?: string;
}

export interface SiegeBattle {
  /** 穩定識別碼：同一場戰鬥重複上傳時用來去重 */
  uid: string;
  /** Siege / SiegeObserver / SiegeTest / WorldGuildBattle... */
  battleType: string;
  wizardId: number;
  wizardName: string;
  guildId: number;
  guildName: string;
  oppGuildId: number;
  oppGuildName: string;
  oppWizardId: number;
  oppWizardName: string;
  battleKey: string;
  /** Unix 秒（戰鬥結束時間） */
  time: number;
  win: boolean;
  /** 公會 rating_id（4003 等；0 = 未知） */
  rank: number;
  /** 防守方三隻魔靈的 master id */
  defense: number[];
  /** 進攻方三隻魔靈的 master id */
  counter: number[];
  /** 進攻隊的符礦快照 */
  counterBuilds?: SiegeBuildSnapshot | null;
  /** 防守隊的符礦快照 */
  defenseBuilds?: SiegeBuildSnapshot | null;
  /** 這場據點戰的三方對局資訊（我方、對手 2、對手 3、分數 / 名次） */
  match?: SiegeMatchInfo | null;
}

export interface SiegeBattlePayload {
  command?: string;
  battleType?: string;
  battle_type?: string;
  wizard_id?: number;
  wizardId?: number;
  wizard_name?: string;
  wizardName?: string;
  guild_id?: number;
  guildId?: number;
  guild_name?: string;
  guildName?: string;
  opp_guild_id?: number;
  oppGuildId?: number;
  opp_guild_name?: string;
  oppGuildName?: string;
  opp_wizard_id?: number;
  oppWizardId?: number;
  opp_wizard_name?: string;
  oppWizardName?: string;
  battleKey?: string | number;
  battle_key?: string | number;
  battleDateTime?: number;
  battle_time?: number;
  battleStartTime?: number;
  tvalue?: number;
  /** SWGT 報告的日期字串（YYYY-MM-DD HH:mm） */
  date?: string;
  /** 我們自己的 SiegeBattle 物件（重新正規化時用） */
  time?: number;
  win_lose?: number;
  win?: boolean;
  result?: string;
  battleRank?: number;
  rank?: number | string;
  rating_id?: number;
  defense?: unknown;
  counter?: unknown;
  defense_units?: unknown;
  counter_units?: unknown;
  counter_builds?: unknown;
  defense_builds?: unknown;
  counterBuilds?: unknown;
  defenseBuilds?: unknown;
  match?: unknown;
  [key: string]: unknown;
}

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const text = (value: unknown): string => (value == null ? "" : String(value).trim());

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>);
  return [];
}

function unitIds(value: unknown): number[] {
  const raw = value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>).units ?? (value as Record<string, unknown>).unit_list ?? value
    : value;
  return [...new Set(
    asArray(raw)
      .map((item) => {
        if (item && typeof item === "object") {
          const row = item as Record<string, unknown>;
          return num(row.unit_master_id ?? row.master ?? row.unit_master ?? row.id ?? row.unit_id);
        }
        return num(item);
      })
      .filter((id) => Number.isInteger(id) && id > 0),
  )].slice(0, 6);
}

/** 只保留外掛送來的必要欄位，避免任意巨大 JSON 塞進 D1 */
export function normalizeBuildSnapshot(value: unknown): SiegeBuildSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as { capturedAt?: unknown; source?: unknown; units?: unknown };
  const units: SiegeBuildUnit[] = [];
  for (const item of asArray(raw.units).slice(0, 6)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const master = num(row.master);
    if (!master || !row.unit || typeof row.unit !== "object") continue;
    units.push({
      master,
      copies: Math.max(1, Math.floor(num(row.copies) || 1)),
      ambiguous: Boolean(row.ambiguous),
      unit: row.unit,
    });
  }
  if (units.length === 0) return null;
  const sources: SiegeBuildSource[] = ["login", "save", "attack-view", "defense-view", "battle-start", "test-deck", "unit-view"];
  const source = sources.includes(raw.source as SiegeBuildSource) ? (raw.source as SiegeBuildSource) : "login";
  const snapshot: SiegeBuildSnapshot = {
    capturedAt: num(raw.capturedAt),
    source,
    units,
  };
  // 單場快照上限 120KB；超過就放棄快照，不影響戰鬥紀錄本身
  if (JSON.stringify(snapshot).length > 120_000) return null;
  return snapshot;
}

/**
 * 賽季獎牌只能來自 `guildsiege_score_var`（外掛存成 medal / scoreVar）。
 * `match_score_increment` 是對局內的分數增量，和賽季積分增減不同，不能拿來當獎牌；
 * 舊資料裡的 `increment` 也沒有來源標記，一律不採用，避免顯示錯誤數字。
 */
function medalOf(row: Record<string, unknown>): number | undefined {
  const value = row.medal ?? row.scoreVar ?? row.score_var ?? row.guildsiege_score_var;
  return value == null || value === "" ? undefined : num(value);
}

/** 只保留三方對局需要的公會欄位；舊資料沒有 match 時回傳 null。 */
export function normalizeMatchInfo(value: unknown): SiegeMatchInfo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const guilds: SiegeMatchGuild[] = [];
  for (const item of asArray(raw.guilds ?? raw.guild_list ?? raw.guild_info_list).slice(0, 5)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const id = num(row.id ?? row.guild_id);
    const name = text(row.name ?? row.guild_name);
    if (!id && !name) continue;
    const guild: SiegeMatchGuild = {
      id,
      name,
      score: num(row.score ?? row.match_score),
      pos: num(row.pos ?? row.pos_id),
      rating: num(row.rating ?? row.rating_id),
    };
    const medal = medalOf(row);
    if (medal != null) {
      guild.medal = medal;
      guild.increment = medal;
    }
    guilds.push(guild);
  }
  if (guilds.length === 0) return null;
  const info: SiegeMatchInfo = {
    matchId: num(raw.matchId ?? raw.match_id),
    siegeId: num(raw.siegeId ?? raw.siege_id),
    guilds,
  };
  const season = num(raw.season ?? raw.season_number);
  if (season) info.season = season;
  const start = timeSeconds(raw.start ?? raw.startTime ?? raw.match_start_time);
  const end = timeSeconds(raw.end ?? raw.endTime ?? raw.match_finish_time);
  if (start) info.start = start;
  if (end) info.end = end;
  return info;
}

/** 上傳 / 讀取用的對局摘要（含上傳者公會），也接受外掛的 snake_case。 */
export function normalizeMatchSummary(value: unknown): SiegeMatchSummary | null {
  const info = normalizeMatchInfo(value);
  if (!info) return null;
  const raw = value as Record<string, unknown>;
  const summary: SiegeMatchSummary = { ...info };
  const myGuildId = num(raw.myGuildId ?? raw.my_guild_id);
  const myGuildName = text(raw.myGuildName ?? raw.my_guild_name);
  if (myGuildId) summary.myGuildId = myGuildId;
  if (myGuildName) summary.myGuildName = myGuildName;
  return summary;
}

/** 公會名稱比對用：去掉零寬字元 / 多餘空白並轉小寫（顯示仍保留原名）。 */
export function siegeGuildKey(name: string | null | undefined): string {
  return (name ?? "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** 對局穩定 key；與 buildSiegeMatches 的 `m:<matchId>` 一致。 */
export function siegeMatchKey(info: SiegeMatchInfo): string {
  if (info.matchId) return `m:${info.matchId}`;
  const guilds = info.guilds
    .map((guild) => (guild.id ? `id:${guild.id}` : `name:${siegeGuildKey(guild.name)}`))
    .filter((key) => key !== "name:")
    .sort();
  return `s:${info.siegeId}:${guilds.join("|")}`;
}

function timeSeconds(value: unknown): number {
  const n = num(value);
  if (!n) return 0;
  // 有些來源是毫秒；魔靈的戰鬥時間是秒（約 1.7e9）
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function winOf(raw: SiegeBattlePayload): boolean {
  if (raw.win_lose != null) return num(raw.win_lose) === 1;
  if (typeof raw.win === "boolean") return raw.win;
  const result = text(raw.result).toLowerCase();
  if (result) return result === "victory" || result === "win" || result === "won" || result === "1";
  return false;
}

/** 把 SWGT 3MDC / SWEX 的各種欄位名稱整理成固定格式；無法辨識時回傳 null */
export function normalizeSiegeBattle(value: unknown): SiegeBattle | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as SiegeBattlePayload;
  const defense = unitIds(raw.defense ?? raw.defense_units);
  const counter = unitIds(raw.counter ?? raw.counter_units);
  const battleType = text(raw.battleType ?? raw.battle_type) || "Siege";
  // 遊戲的「我方防守」戰報只會送防守隊（view_battle_deck_info 只有 index 1），
  // 進攻隊是對手的隊伍、客戶端拿不到；SiegeObserver 允許只有防守隊的紀錄。
  if (defense.length !== 3) return null;
  if (counter.length < 1 && battleType !== "SiegeObserver") return null;
  const counterBuilds = normalizeBuildSnapshot(raw.counter_builds ?? raw.counterBuilds);
  const defenseBuilds = normalizeBuildSnapshot(raw.defense_builds ?? raw.defenseBuilds);
  const matchInfo = normalizeMatchInfo(raw.match);
  const wizardId = num(raw.wizard_id ?? raw.wizardId);
  const wizardName = text(raw.wizard_name ?? raw.wizardName ?? raw.attacker);
  const battleKey = text(raw.battleKey ?? raw.battle_key);
  const dateText = text(raw.date);
  const parsedDate = dateText ? Date.parse(dateText.replace(" ", "T")) : Number.NaN;
  const time =
    timeSeconds(raw.battleDateTime || raw.battle_time || raw.tvalue || raw.battleStartTime || raw.time) ||
    (Number.isFinite(parsedDate) ? Math.floor(parsedDate / 1000) : 0);
  if (!wizardId && !wizardName && !battleKey && !time) return null;

  const guildId = num(raw.guild_id ?? raw.guildId);
  const oppGuildId = num(raw.opp_guild_id ?? raw.oppGuildId);
  const oppWizardId = num(raw.opp_wizard_id ?? raw.oppWizardId);
  const rank = num(raw.battleRank ?? raw.rank ?? raw.rating_id);
  const battle: SiegeBattle = {
    uid: "",
    battleType,
    wizardId,
    wizardName,
    guildId,
    guildName: text(raw.guild_name ?? raw.guildName),
    oppGuildId,
    oppGuildName: text(raw.opp_guild_name ?? raw.oppGuildName ?? raw.defenseGuild),
    oppWizardId,
    oppWizardName: text(raw.opp_wizard_name ?? raw.oppWizardName),
    battleKey,
    time,
    win: winOf(raw),
    rank,
    defense,
    counter,
    ...(counterBuilds ? { counterBuilds } : {}),
    ...(defenseBuilds ? { defenseBuilds } : {}),
    ...(matchInfo ? { match: matchInfo } : {}),
  };
  battle.uid = siegeBattleUid(battle);
  return battle;
}

/** 同一場战斗的穩定 key；battle_key 優先，沒有時用時間與雙方隊伍 */
export function siegeBattleUid(battle: Omit<SiegeBattle, "uid"> | SiegeBattle): string {
  const key = battle.battleKey || String(battle.time || 0);
  return [
    battle.battleType,
    battle.wizardId,
    key,
    battle.defense.join("-"),
    battle.counter.join("-"),
  ].join("|").slice(0, 400);
}

/** 合併多個來源、依 uid 去重，新的資料優先，最後依時間新到舊排序 */
export function mergeSiegeBattles(...lists: SiegeBattle[][]): SiegeBattle[] {
  const map = new Map<string, SiegeBattle>();
  for (const list of lists) {
    for (const battle of list) {
      if (!battle || !battle.uid) continue;
      const current = map.get(battle.uid);
      const winner = !current || battle.time >= current.time ? battle : current;
      // 雲端可能有符礦快照 / 三方對局資訊、本機手動匯入的同一場沒有；不要因為本機較新就蓋掉
      const merged = { ...winner };
      const counterBuilds = winner.counterBuilds ?? current?.counterBuilds ?? null;
      const defenseBuilds = winner.defenseBuilds ?? current?.defenseBuilds ?? null;
      const matchInfo = winner.match ?? current?.match ?? null;
      if (counterBuilds && !winner.counterBuilds) merged.counterBuilds = counterBuilds;
      if (defenseBuilds && !winner.defenseBuilds) merged.defenseBuilds = defenseBuilds;
      if (matchInfo && !winner.match) merged.match = matchInfo;
      map.set(battle.uid, merged);
    }
  }
  return [...map.values()].sort((a, b) => (b.time || 0) - (a.time || 0));
}

/**
 * 公會 rating_id → 牌位標籤。
 * 遊戲的 rating_id 是 3001–3003 = C1–C3、4001–4003 = G1–G3（例如 4003 = G3，不是 G1）。
 */
export function siegeRankLabel(rank: number): string {
  const band = Math.floor(rank / 1000);
  const tier = rank % 10;
  if (band === 4 && tier >= 1 && tier <= 3) return `G${tier}`;
  if (band === 3 && tier >= 1 && tier <= 3) return `C${tier}`;
  return rank > 0 ? `#${rank}` : "—";
}

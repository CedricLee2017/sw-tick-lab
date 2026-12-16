/**
 * 據點戰紀錄匯入：
 * - SWGT 3MDC 外掛存下來的 `3MDC-*.json`（單場或陣列）
 * - SWGT / SW Tick Lab 的 `{ battles: [...] }` JSON
 * - SWEX FullLogger 的 full_log.txt（BattleGuildSiegeStart_v2 + 對戰摘要）
 *
 * 只處理「自己的進攻紀錄」；觀戰紀錄（SiegeObserver）之後可再擴充。
 */
import { del, get, set } from "idb-keyval";
import {
  mergeSiegeBattles,
  normalizeSiegeBattle,
  type SiegeBattle,
  type SiegeBuildSnapshot,
  type SiegeBuildSource,
  type SiegeMatchGuild,
  type SiegeMatchInfo,
} from "./siegeBattleCore";

export interface SiegeLogParseResult {
  battles: SiegeBattle[];
  commands: Record<string, number>;
  blocks: number;
}

const LOCAL_KEY = "swtick:siege-battles:v1";

const asArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>);
  return [];
};

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const text = (value: unknown): string => (value == null ? "" : String(value).trim());

function collectBattleObjects(value: unknown, out: SiegeBattle[], depth = 0, seen = new Set<unknown>()): void {
  if (depth > 8 || !value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectBattleObjects(item, out, depth + 1, seen);
    return;
  }
  const row = value as Record<string, unknown>;
  // 3MDC / 我們自己的格式
  if (
    row.command === "3MDCBattleLog" ||
    row.battleType != null ||
    row.battle_type != null ||
    (row.defense != null && row.counter != null)
  ) {
    const battle = normalizeSiegeBattle(row);
    if (battle) {
      out.push(battle);
      return;
    }
  }
  // 常見包裝：{ battles: [...] } / { response: {...} } / { data: {...} }
  for (const key of ["battles", "response", "request", "data", "log_list", "items"]) {
    if (key in row) collectBattleObjects(row[key], out, depth + 1, seen);
  }
  // 最後才掃其他欄位，避免把符文 / 魔靈清單整份展開
  const skip = new Set([
    "runes", "artifacts", "unit_list", "guildsiege_my_unit_list", "guildsiege_opp_unit_list",
    "wizard_info", "guild", "decks", "members", "monsters", "units", "stats", "raw",
  ]);
  for (const [key, child] of Object.entries(row)) {
    if (skip.has(key) || key in { battles: 1, response: 1, request: 1, data: 1, log_list: 1, items: 1 }) continue;
    if (child && typeof child === "object") collectBattleObjects(child, out, depth + 1, seen);
  }
}

/** 解析 JSON 檔（3MDC 單場、陣列、SWGT 報告、原始據點戰報或我們的備份） */
export function parseSiegeJson(textValue: string): SiegeBattle[] {
  let root: unknown;
  try {
    root = JSON.parse(textValue.replace(/^\uFEFF/, ""));
  } catch {
    return [];
  }
  const out: SiegeBattle[] = [];
  collectBattleObjects(root, out);

  // 原始 GetGuildSiegeBattleLog 回應（新客戶端把雙方隊伍放在 view_battle_deck_info）
  const wrapped = root as any;
  const response = wrapped?.response ?? wrapped;
  if (response && typeof response === "object" && (response.log_list || response.command === "GetGuildSiegeBattleLog")) {
    const parser = new SiegeLogParser();
    parser.ingest({
      command: response.command || "GetGuildSiegeBattleLog",
      request: wrapped?.request,
      response,
    });
    out.push(...parser.result());
  }

  return mergeSiegeBattles(out);
}

interface PendingBattle extends SiegeBattle {
  /** 已經由結果或摘要比對到勝負 */
  resolved: boolean;
}

interface ObserverDefense {
  key: string;
  baseId: number;
  deckId: number;
  wizardId: number;
  units: number[];
  attackWizardId: number;
  battleStartTime: number;
}

interface ObserverAttack {
  key: string;
  baseId: number;
  deckId: number;
  attackWizardId: number;
  attackWizardName: string;
  units: number[];
  battleStartTime: number;
}

interface SiegeLogBlock {
  command: string;
  request?: any;
  response?: any;
}

/**
 * 逐行解析 SWEX full_log.txt 的據點戰區塊。
 * 會把 `BattleGuildSiegeStart_v2`（雙方隊伍）與
 * `getGuildSiegeMatchBattleLogSummary_v2` / `BattleGuildSiegeResult`（勝負）配對。
 */
class SiegeLogParser {
  readonly battles = new Map<string, SiegeBattle>();
  readonly commands: Record<string, number> = {};
  private readonly guildNames = new Map<number, string>();
  private readonly guildRatings = new Map<number, number>();
  private readonly wizardGuild = new Map<number, number>();
  private readonly wizardNames = new Map<number, string>();
  private readonly pending: PendingBattle[] = [];
  private readonly observerDefenses: ObserverDefense[] = [];
  private readonly observerAttacks: ObserverAttack[] = [];
  /** 從攻擊 / 防守隊伍詳情、戰鬥開始封包抓到的完整符礦快照 */
  private readonly builds = new Map<string, SiegeBuildSnapshot>();
  /** 賽季獎牌（key = `siege_id:guild_id`；來自結算封包，只有自己公會的 guildsiege_score_var） */
  private readonly medals = new Map<string, number>();
  /** 目前這場據點戰的三方公會（MatchupInfo / 戰報 guild_info_list） */
  private currentMatch: SiegeMatchInfo | null = null;
  private viewerWizardId = 0;
  blocks = 0;

  ingest(block: SiegeLogBlock): void {
    this.blocks++;
    const command = block.response?.command || block.request?.command || block.command;
    if (!command) return;
    this.commands[command] = (this.commands[command] ?? 0) + 1;
    if (num(block.request?.wizard_id)) this.viewerWizardId = num(block.request?.wizard_id);

    if (
      (command === "GetGuildSiegeBaseDefenseUnitList" ||
        command === "GetGuildSiegeBaseDefenseUnitListPreset" ||
        command === "GetGuildSiegeDefenseDeckByWizardId") &&
      block.response
    ) {
      this.ingestDefenseList(block.request, block.response);
      return;
    }
    if (command === "GetGuildSiegeAttackUnitListInBattle" && block.response) {
      this.ingestAttackList(block.request, block.response);
      return;
    }
    if (command === "GetGuildSiegeAttackUnitInfoInBattle" && block.response) {
      this.ingestAttackUnitInfo(block.request, block.response);
      return;
    }
    if (command === "GetGuildSiegeDefenseDeckListAlly" && block.response) {
      this.ingestDefenseAlly(block.response);
      return;
    }
    if (
      (command === "GetGuildSiegeBattleLog" ||
        command === "GetGuildSiegeBattleLogByWizardId" ||
        command === "GetGuildSiegeBattleLogByDeckId") &&
      block.response
    ) {
      this.ingestBattleLog(block.request, block.response);
      return;
    }
    if (command === "BattleGuildSiegeStart_v2" && block.response) {
      this.startBattle(block.response);
      return;
    }
    if (command === "BattleGuildSiegeResult") {
      this.finishBattle(block.request, block.response);
      return;
    }
    if (command === "getGuildSiegeMatchBattleLogSummary_v2" && block.response) {
      this.ingestSummary(block.response);
      return;
    }
    if ((command === "GetGuildSiegeMatchupInfo" || command === "GetGuildSiegeMatchupInfoForFinished") && block.response) {
      this.ingestMatchup(block.response);
      return;
    }
    if (command === "GetGuildSiegeRankingInfo" && block.response) {
      this.ingestRanking(block.response);
      return;
    }
    if (command === "GetGuildSiegeMatchLog" && block.response) {
      this.ingestMatchLog(block.response);
      return;
    }
    if ((command === "getGuildSiegeMatchResult" || command === "GetGuildSiegeMatchResult") && block.response) {
      this.ingestMatchResult(block.response);
      return;
    }
    if (command === "SetGuildSiegeBattleReplayData" && block.request) {
      this.ingestReplay(block.request, block.response);
    }
  }

  result(): SiegeBattle[] {
    // 只剩已配到勝負的；沒有結果的不匯入，避免把中離 / 未完成戰鬥算進去
    for (const battle of this.pending) this.remember(battle);
    return [...this.battles.values()].sort((a, b) => (b.time || 0) - (a.time || 0));
  }

  private remember(battle: SiegeBattle & { resolved?: boolean }): void {
    if (!battle.resolved) return;
    const normalized = normalizeSiegeBattle(battle);
    if (!normalized) return;
    this.battles.set(normalized.uid, normalized);
  }

  private ingestMatchup(resp: any): void {
    this.ingestGuilds(resp);
    const match = resp.match_info;
    if (!match) return;
    const rating = num(match.rating_id);
    const myGuild = num(match.guild_id);
    if (myGuild && rating) this.guildRatings.set(myGuild, rating);
    for (const guild of asArray(resp.guild_list)) {
      const row = guild as any;
      const id = num(row.guild_id);
      if (id) {
        if (row.guild_name) this.guildNames.set(id, String(row.guild_name));
        const r = num(row.rating_id);
        if (r) this.guildRatings.set(id, r);
      }
    }
    const info = this.matchInfoFromGuilds(
      asArray(resp.guild_list),
      num(match.match_id),
      num(match.siege_id),
    );
    if (info) this.currentMatch = info;
    for (const wizard of asArray(resp.wizard_info_list)) {
      const row = wizard as any;
      const id = num(row.wizard_id);
      const gid = num(row.guild_id);
      if (id) {
        if (row.wizard_name) this.wizardNames.set(id, String(row.wizard_name));
        if (gid) this.wizardGuild.set(id, gid);
      }
    }
  }

  private ingestRanking(resp: any): void {
    const info = resp.guildsiege_ranking_info;
    if (!info) return;
    const gid = num(info.guild_id);
    const rating = num(info.rating_id);
    if (gid && rating) this.guildRatings.set(gid, rating);
  }

  /**
   * 賽季紀錄（GetGuildSiegeMatchLog）：真正的賽季獎牌在 `guildsiege_score_var`，
   * 而且是「自己公會」那一筆；記下來讓之後（或先前）匯入的戰報也能顯示。
   */
  private ingestMatchLog(resp: any): void {
    const medals: Array<{ siegeId: number; guildId: number; value: number }> = [];
    for (const raw of asArray(resp?.guildsiege_match_log_list)) {
      const entry = raw as any;
      const siegeId = num(entry?.siege_id);
      const guildId = num(entry?.guild_id);
      if (!siegeId || !guildId || entry?.siege_score_var == null) continue;
      const value = num(entry.siege_score_var);
      this.medals.set(`${siegeId}:${guildId}`, value);
      medals.push({ siegeId, guildId, value });
    }
    for (const medal of medals) this.applyMedal(medal.siegeId, medal.guildId, medal.value);
  }

  /** 對局結算畫面（getGuildSiegeMatchResult）：只有 siege_id，用目前登入者的公會補上獎牌。 */
  private ingestMatchResult(resp: any): void {
    const result = resp?.guildsiege_match_result || resp;
    const siegeId = num(result?.siege_id);
    const guildId = num(this.wizardGuild.get(this.viewerWizardId));
    if (!siegeId || !guildId || result?.guildsiege_score_var == null) return;
    const value = num(result.guildsiege_score_var);
    this.medals.set(`${siegeId}:${guildId}`, value);
    this.applyMedal(siegeId, guildId, value);
  }

  /** 把獎牌補到已經匯入的戰報（封包順序不固定，賽季紀錄可能比較晚到）。 */
  private applyMedal(siegeId: number, guildId: number, value: number): void {
    for (const battle of this.battles.values()) {
      const match = battle.match;
      if (!match || num(match.siegeId) !== siegeId) continue;
      const guild = match.guilds.find((item) => item.id === guildId);
      if (guild) {
        guild.increment = value;
        guild.medal = value;
      }
    }
  }

  private ingestGuilds(resp: any): void {
    for (const wizard of asArray(resp.wizard_info_list)) {
      const row = wizard as any;
      const id = num(row.wizard_id);
      const gid = num(row.guild_id);
      if (id) {
        if (row.wizard_name) this.wizardNames.set(id, String(row.wizard_name));
        if (gid) this.wizardGuild.set(id, gid);
      }
      if (gid && row.guild_name) this.guildNames.set(gid, String(row.guild_name));
    }
    for (const guild of asArray(resp.guild_list)) {
      const row = guild as any;
      const id = num(row.guild_id);
      if (id) {
        if (row.guild_name) this.guildNames.set(id, String(row.guild_name));
        const r = num(row.rating_id);
        if (r) this.guildRatings.set(id, r);
      }
    }
  }

  private matchInfoFromGuilds(guilds: unknown[], matchId: number, siegeId: number): SiegeMatchInfo | null {
    const list: SiegeMatchGuild[] = asArray(guilds)
      .map((raw) => {
        const guild = raw as any;
        return {
          id: num(guild?.guild_id ?? guild?.id),
          name: text(guild?.guild_name ?? guild?.name),
          score: num(guild?.match_score ?? guild?.score),
          pos: num(guild?.pos_id ?? guild?.pos),
          rating: num(guild?.rating_id ?? guild?.rating),
        };
      })
      .filter((guild) => guild.id || guild.name);
    if (list.length < 2) return null;
    list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (a.pos ?? 0) - (b.pos ?? 0) || a.name.localeCompare(b.name));
    for (const guild of list) {
      const medal = this.medals.get(`${siegeId}:${guild.id}`);
      if (medal != null) {
        guild.increment = medal;
        guild.medal = medal;
      }
    }
    return { matchId, siegeId, guilds: list };
  }

  private matchInfoFromGroup(group: any): SiegeMatchInfo | null {
    const guilds = asArray(group?.guild_info_list);
    if (guilds.length < 2) return null;
    const first = guilds[0] as any;
    const info = this.matchInfoFromGuilds(guilds, num(first?.match_id), num(first?.siege_id));
    if (info) this.currentMatch = info;
    return info;
  }

  private startBattle(resp: any): void {
    this.ingestGuilds(resp);
    const wizardId = num(resp.wizard_info?.wizard_id);
    const wizardName = text(resp.wizard_info?.wizard_name);
    if (wizardId && wizardName) this.wizardNames.set(wizardId, wizardName);

    const myUnits = asArray(resp.guildsiege_my_unit_list) as any[];
    const counter = myUnits
      .map((unit: any) => num(unit?.unit_master_id))
      .filter((id) => id > 0);
    const oppRows = asArray(resp.guildsiege_opp_unit_list) as any[];
    const oppUnits = oppRows.map((unit: any) => unit?.unit_info).filter(Boolean);
    const defense = oppUnits
      .map((unit: any) => num(unit?.unit_master_id))
      .filter((id) => id > 0);
    if (counter.length !== 3 || defense.length !== 3) return;

    const oppWizardId = num(oppUnits[0]?.wizard_id) || num(oppRows[0]?.unit_info?.wizard_id);
    const guildId = this.wizardGuild.get(wizardId) ?? 0;
    const oppGuildId = this.wizardGuild.get(oppWizardId) ?? 0;
    const rank = this.guildRatings.get(guildId) ?? 0;
    const time = num(resp.tvalue) || Math.floor(Date.now() / 1000);
    const counterBuilds = this.snapshotFromUnits(myUnits, "battle-start", time);
    const defenseBuilds = this.snapshotFromUnits(oppUnits, "battle-start", time);
    if (counterBuilds) this.cacheBuild(wizardId, counterBuilds);
    if (defenseBuilds) this.cacheBuild(oppWizardId, defenseBuilds);
    const battle: PendingBattle = {
      uid: "",
      battleType: "Siege",
      wizardId,
      wizardName,
      guildId,
      guildName: this.guildNames.get(guildId) ?? "",
      oppGuildId,
      oppGuildName: this.guildNames.get(oppGuildId) ?? "",
      oppWizardId,
      oppWizardName: this.wizardNames.get(oppWizardId) ?? "",
      battleKey: text(resp.battle_key),
      time,
      win: false,
      rank,
      defense,
      counter,
      ...(counterBuilds ? { counterBuilds } : {}),
      ...(defenseBuilds ? { defenseBuilds } : {}),
      ...(this.currentMatch ? { match: this.currentMatch } : {}),
      resolved: false,
    };
    battle.uid = `${battle.battleType}|${battle.wizardId}|${battle.battleKey || battle.time}|${battle.defense.join("-")}|${battle.counter.join("-")}`;
    this.pending.push(battle);
  }

  private finishBattle(req: any, resp: any): void {
    const battleKey = text(req?.battle_key ?? resp?.battle_key);
    const wizardId = num(req?.wizard_id ?? resp?.wizard_id);
    if (!battleKey) return;
    const battle = [...this.pending]
      .reverse()
      .find((item) => !item.resolved && item.battleKey === battleKey && (!wizardId || item.wizardId === wizardId));
    if (!battle) return;
    battle.win = num(req?.win_lose) === 1;
    battle.time = num(resp?.tvalue) || battle.time || Math.floor(Date.now() / 1000);
    battle.resolved = true;
    this.remember(battle);
  }

  private ingestSummary(resp: any): void {
    this.ingestGuilds(resp);
    const logs = asArray(resp.wizard_battle_log_list);
    if (logs.length === 0) return;
    for (const raw of logs) {
      const row = raw as any;
      // log_type 1 = 自己進攻；2 = 自己被攻擊
      if (num(row.log_type) !== 1) continue;
      const wizardId = num(row.wizard_id);
      const time = num(row.log_timestamp);
      if (!wizardId || !time) continue;
      const win = num(row.win_lose) === 1;
      const candidates = this.pending
        .filter((item) => !item.resolved && item.wizardId === wizardId && (!item.time || item.time <= time + 5))
        .sort((a, b) => b.time - a.time);
      const battle = candidates[0];
      if (!battle) continue;
      battle.win = win;
      battle.time = time;
      battle.oppWizardId = num(row.opp_wizard_id) || battle.oppWizardId;
      battle.oppGuildId = num(row.opp_guild_id) || battle.oppGuildId;
      battle.oppWizardName = this.wizardNames.get(battle.oppWizardId) ?? battle.oppWizardName;
      battle.oppGuildName = this.guildNames.get(battle.oppGuildId) ?? battle.oppGuildName;
      battle.resolved = true;
      this.remember(battle);
    }
  }

  private ingestReplay(req: any, resp: any): void {
    const info = req.battle_info;
    if (!info) return;
    // 只有同公會的測試戰才會是 guild_id == opp_guild_id
    if (num(info.guild_id) !== num(info.opp_guild_id)) return;
    const wizardId = num(info.wizard_id);
    const oppWizardId = num(info.opp_wizard_id);
    const counter = asArray(info.unit_list?.[0]).map((id) => num(id)).filter((id) => id > 0);
    const defense = asArray(info.opp_unit_list?.[0]).map((id) => num(id)).filter((id) => id > 0);
    if (counter.length !== 3 || defense.length !== 3) return;
    const win = num(info.result_list?.[0]) === 1;
    const time = num(resp?.tvalue) || Math.floor(Date.now() / 1000);
    this.remember({
      uid: "",
      battleType: "SiegeTest",
      wizardId,
      wizardName: text(info.wizard_name) || this.wizardNames.get(wizardId) || "",
      guildId: num(info.guild_id),
      guildName: text(info.guild_name) || this.guildNames.get(num(info.guild_id)) || "",
      oppGuildId: num(info.opp_guild_id),
      oppGuildName: text(info.opp_guild_name) || this.guildNames.get(num(info.opp_guild_id)) || "",
      oppWizardId,
      oppWizardName: text(info.opp_wizard_name) || this.wizardNames.get(oppWizardId) || "",
      battleKey: text(req.battle_key),
      time,
      win,
      rank: this.guildRatings.get(num(info.guild_id)) ?? 0,
      defense,
      counter,
      resolved: true,
    } as PendingBattle);
  }

  /** 遊戲內據點防守頁：記住每個防守隊與最近一次被攻擊時間 */
  private ingestDefenseList(req: any, resp: any): void {
    const requestBaseId = num(req?.base_number);
    const statuses = asArray(resp.defense_deck_status_list);
    const baseByDeck = new Map<number, number>();
    for (const raw of asArray(resp.defense_assign_list)) {
      const row = raw as any;
      const deckId = num(row?.deck_id);
      const baseId = num(row?.base_number);
      if (deckId && baseId) baseByDeck.set(deckId, baseId);
    }
    for (const raw of asArray(resp.wizard_info_list)) {
      const wizard = raw as any;
      const id = num(wizard?.wizard_id);
      const guildId = num(wizard?.guild_id);
      if (!id) continue;
      if (wizard.wizard_name) this.wizardNames.set(id, String(wizard.wizard_name));
      if (guildId) this.wizardGuild.set(id, guildId);
    }
    for (const raw of asArray(resp.defense_deck_list)) {
      const deck = raw as any;
      const deckId = num(deck.deck_id);
      const wizardId = num(deck.wizard_id);
      if (!deckId || !wizardId) continue;
      const baseId = baseByDeck.get(deckId) || requestBaseId;
      const units = asArray(resp.defense_unit_list)
        .filter((unit: any) => num(unit?.deck_id) === deckId && unit?.unit_info)
        .map((unit: any) => ({
          pos: num(unit.pos_id),
          master: num(unit.unit_info.unit_master_id),
          unique: num(unit.unit_info.unit_id),
        }))
        .filter((unit) => unit.master > 0)
        .sort((a, b) => a.pos - b.pos);
      if (units.length !== 3) continue;
      const status = statuses.find((row: any) => num(row?.deck_id) === deckId) as any;
      const attackWizardId = num(status?.attack_wizard_id);
      const battleStartTime = num(status?.battle_start_time);
      const key = `${deckId}:${wizardId}:${units.map((unit) => unit.unique).join("-")}`;
      if (this.observerDefenses.some((row) => row.key === key)) continue;
      this.observerDefenses.push({
        key,
        baseId,
        deckId,
        wizardId,
        units: units.map((unit) => unit.master),
        attackWizardId,
        battleStartTime,
      });
    }
  }

  /** 遊戲內攻擊隊伍頁：記住某個 base / deck 的進攻隊 */
  private ingestAttackList(req: any, resp: any): void {
    const baseId = num(req?.base_number);
    const deckId = num(req?.deck_id);
    const wizardInfo = asArray(resp.wizard_info_list);
    for (const raw of asArray(resp.guildsiege_attack_unit_list)) {
      const deck = raw as any;
      const attackWizardId = num(deck.wizard_id);
      if (!attackWizardId) continue;
      const units = asArray(deck.unit_list)
        .map((unit: any) => ({ pos: num(unit?.pos_id), master: num(unit?.unit_master_id) }))
        .filter((unit) => unit.master > 0)
        .sort((a, b) => a.pos - b.pos);
      if (units.length !== 3) continue;
      const info = (wizardInfo.find((row: any) => num(row?.wizard_id) === attackWizardId) ?? wizardInfo[0]) as any;
      const attackWizardName = text(info?.wizard_name) || this.wizardNames.get(attackWizardId) || "";
      const key = `${deckId}:${attackWizardId}:${units.map((unit) => unit.master).join("-")}`;
      if (this.observerAttacks.some((row) => row.key === key)) continue;
      this.observerAttacks.push({
        key,
        baseId,
        deckId,
        attackWizardId,
        attackWizardName,
        units: units.map((unit) => unit.master),
        battleStartTime: num(resp.tvalue),
      });
    }
  }

  /**
   * 遊戲內據點戰紀錄：優先直接用 view_battle_deck_info（index 0 = 進攻、index 1 = 防守）。
   * log_type 1 = 我方進攻、log_type 2 = 我方防守。舊客戶端沒有 view 時才用觀察名單配對。
   */
  private ingestBattleLog(req: any, resp: any): void {
    const logType = num(resp.log_type ?? req?.log_type);
    const viewerGuildId = this.wizardGuild.get(this.viewerWizardId) ?? 0;

    for (const rawGroup of asArray(resp.log_list)) {
      const group = rawGroup as any;
      for (const rawGuild of asArray(group.guild_info_list)) {
        const guild = rawGuild as any;
        const id = num(guild.guild_id);
        if (!id) continue;
        if (guild.guild_name) this.guildNames.set(id, String(guild.guild_name));
        const rating = num(guild.rating_id);
        if (rating) this.guildRatings.set(id, rating);
      }
      const matchInfo = this.matchInfoFromGroup(group);

      for (const rawRow of asArray(group.battle_log_list)) {
        const row = rawRow as any;
        const baseNumber = num(row.base_number);
        // log_type 1：wizard_id = 進攻方；log_type 2：wizard_id = 防守方
        const defenseSideIsRow = logType === 2;
        const attackWizardId = num(defenseSideIsRow ? row.opp_wizard_id : row.wizard_id);
        const defenseWizardId = num(defenseSideIsRow ? row.wizard_id : row.opp_wizard_id);
        const attackGuildId = num(defenseSideIsRow ? row.opp_guild_id : row.guild_id);
        const defenseGuildId = num(defenseSideIsRow ? row.guild_id : row.opp_guild_id);
        const attackWizardName = text(defenseSideIsRow ? row.opp_wizard_name : row.wizard_name);
        const defenseWizardName = text(defenseSideIsRow ? row.wizard_name : row.opp_wizard_name);
        const attackGuildName = text(defenseSideIsRow ? row.opp_guild_name : row.guild_name);
        const defenseGuildName = text(defenseSideIsRow ? row.guild_name : row.opp_guild_name);
        const timestamp = num(row.log_timestamp);
        if (!timestamp) continue;

        const view = this.viewDecks(row);
        let defenseUnits = view ? view.defense : [];
        let counterUnits = view ? view.counter : [];
        let observerDefense: ObserverDefense | undefined;
        let observerAttack: ObserverAttack | undefined;

        if (defenseUnits.length !== 3 || (counterUnits.length < 1 && !defenseSideIsRow)) {
          observerDefense = this.observerDefenses.find((item) =>
            item.baseId === baseNumber && item.wizardId === defenseWizardId,
          );
          if (!observerDefense) continue;
          observerAttack = this.observerAttacks.find((item) =>
            item.attackWizardId === attackWizardId &&
            item.deckId === observerDefense!.deckId &&
            (!observerDefense!.battleStartTime || item.battleStartTime > observerDefense!.battleStartTime) &&
            (!item.battleStartTime || item.battleStartTime < timestamp),
          );
          if (!observerAttack) continue;
          defenseUnits = observerDefense.units;
          counterUnits = observerAttack.units;
        }

        const counterBuilds = this.getBuild(attackWizardId, counterUnits);
        const defenseBuilds = this.getBuild(defenseWizardId, defenseUnits);
        this.remember({
          uid: "",
          battleType: defenseSideIsRow ? "SiegeObserver" : "Siege",
          wizardId: attackWizardId,
          wizardName: attackWizardName || this.wizardNames.get(attackWizardId) || "",
          guildId: attackGuildId,
          guildName: attackGuildName || this.guildNames.get(attackGuildId) || "",
          oppGuildId: defenseGuildId,
          oppGuildName: defenseGuildName || this.guildNames.get(defenseGuildId) || "",
          oppWizardId: defenseWizardId,
          oppWizardName: defenseWizardName || this.wizardNames.get(defenseWizardId) || "",
          battleKey: [num(row.siege_id), num(row.match_id), num(row.log_id) || timestamp, baseNumber].join(":"),
          time: timestamp,
          win: num(row.win_lose) === 1,
          rank:
            this.guildRatings.get(attackGuildId) ??
            this.guildRatings.get(viewerGuildId) ??
            0,
          defense: defenseUnits,
          counter: counterUnits,
          ...(counterBuilds ? { counterBuilds } : {}),
          ...(defenseBuilds ? { defenseBuilds } : {}),
          ...(matchInfo ? { match: matchInfo } : {}),
          resolved: true,
        } as PendingBattle);

        if (observerAttack) {
          const attackIndex = this.observerAttacks.indexOf(observerAttack);
          if (attackIndex >= 0) this.observerAttacks.splice(attackIndex, 1);
        }
        if (observerDefense && num(row.win_lose) === 1) {
          const defenseIndex = this.observerDefenses.indexOf(observerDefense);
          if (defenseIndex >= 0) this.observerDefenses.splice(defenseIndex, 1);
        }
      }
    }
  }

  /** 遊戲內攻擊隊伍詳情：target_unit_info 是 3 隻完整魔靈（含符文 / 神器） */
  private ingestAttackUnitInfo(req: any, resp: any): void {
    const units = asArray(resp.target_unit_info);
    if (units.length === 0) return;
    const first = units[0] as any;
    const wizardId = num(first?.wizard_id) || num(req?.target_wizard_id);
    const snapshot = this.snapshotFromUnits(units, "attack-view", num(resp.tvalue));
    if (snapshot) this.cacheBuild(wizardId, snapshot);
  }

  /** 遊戲內隊友防守隊伍：defense_deck_list 每個 deck 的 target_unit_info */
  private ingestDefenseAlly(resp: any): void {
    const decks = resp.defense_deck_list;
    const list = Array.isArray(decks) ? decks : Object.values(decks ?? {});
    for (const deck of list as any[]) {
      const units = asArray(deck?.target_unit_info);
      if (units.length === 0) continue;
      const first = units[0] as any;
      const wizardId = num(first?.wizard_id);
      const snapshot = this.snapshotFromUnits(units, "defense-view", num(resp.tvalue));
      if (snapshot) this.cacheBuild(wizardId, snapshot);
    }
  }

  private buildKey(wizardId: number, masters: number[]): string {
    return `${wizardId}|${[...masters].sort((a, b) => a - b).join("-")}`;
  }

  private cacheBuild(wizardId: number, snapshot: SiegeBuildSnapshot): void {
    if (!wizardId || snapshot.units.length === 0) return;
    const key = this.buildKey(wizardId, snapshot.units.map((unit) => unit.master));
    const existing = this.builds.get(key);
    if (existing && existing.capturedAt > snapshot.capturedAt) return;
    this.builds.set(key, snapshot);
  }

  private getBuild(wizardId: number, masters: number[]): SiegeBuildSnapshot | null {
    if (!wizardId || masters.length === 0) return null;
    return this.builds.get(this.buildKey(wizardId, masters)) ?? null;
  }

  private snapshotFromUnits(
    units: any[],
    source: SiegeBuildSource,
    capturedAt: number,
  ): SiegeBuildSnapshot | null {
    const list = units.filter((unit) => unit && num(unit.unit_master_id));
    if (list.length === 0) return null;
    const hasGear = list.some(
      (unit) => asArray(unit.runes).length > 0 || asArray(unit.artifacts).length > 0,
    );
    if (!hasGear) return null;
    return {
      capturedAt: capturedAt || Math.floor(Date.now() / 1000),
      source,
      units: list.slice(0, 3).map((unit) => ({
        master: num(unit.unit_master_id),
        copies: 1,
        ambiguous: false,
        unit: this.slimUnit(unit),
      })),
    };
  }

  /** 只保留顯示符礦需要的欄位，避免把整個 unit 物件塞進上傳資料 */
  private slimUnit(unit: any): any {
    return {
      unit_id: num(unit.unit_id),
      unit_master_id: num(unit.unit_master_id),
      unit_level: num(unit.unit_level),
      class: num(unit.class),
      con: num(unit.con),
      atk: num(unit.atk),
      def: num(unit.def),
      spd: num(unit.spd),
      resist: num(unit.resist),
      accuracy: num(unit.accuracy),
      critical_rate: num(unit.critical_rate),
      critical_damage: num(unit.critical_damage),
      skills: asArray(unit.skills),
      runes: asArray(unit.runes).map((r: any) => ({
        rune_id: num(r.rune_id),
        slot_no: num(r.slot_no),
        rank: num(r.rank),
        class: num(r.class),
        set_id: num(r.set_id),
        upgrade_limit: num(r.upgrade_limit),
        upgrade_curr: num(r.upgrade_curr),
        pri_eff: asArray(r.pri_eff),
        prefix_eff: asArray(r.prefix_eff),
        sec_eff: asArray(r.sec_eff),
        ancient: Boolean(r.ancient),
      })),
      artifacts: asArray(unit.artifacts).map((a: any) => ({
        rid: num(a.rid ?? a.artifact_id),
        type: num(a.type),
        attribute: num(a.attribute),
        unit_style: num(a.unit_style),
        pri_effect: asArray(a.pri_effect),
        sec_effects: asArray(a.sec_effects),
        level: num(a.level),
        rank: num(a.rank),
        natural_rank: num(a.natural_rank),
        locked: Boolean(a.locked),
      })),
    };
  }

  /** 遊戲的 view_battle_deck_info：index 0 = 進攻隊、index 1 = 防守隊 */
  private viewDecks(row: any): { counter: number[]; defense: number[] } | null {
    const view = row?.view_battle_deck_info;
    if (!view) return null;
    const pick = (index: number): number[] => {
      const raw = Array.isArray(view) ? view[index] : view?.[String(index)];
      return asArray(raw)
        .map((item) => {
          if (item && typeof item === "object") {
            const unit = item as any;
            return num(unit.unit_master_id ?? unit.master ?? unit.unit_master ?? unit.id);
          }
          return num(item);
        })
        .filter((id) => Number.isInteger(id) && id > 0);
    };
    const counter = pick(0);
    const defense = pick(1);
    // 防守紀錄（log_type 2）只有 index 1；進攻隊是對手隊伍，客戶端拿不到
    if (defense.length !== 3) return null;
    return { counter, defense };
  }
}

/** 已經讀成字串的 FullLogger（例如貼上或較小的檔案） */
export function parseSiegeLogText(textValue: string): SiegeLogParseResult {
  const parser = new SiegeLogParser();
  let command = "";
  let request: any;
  let response: any;
  let state: "none" | "cmd" | "req" | "resp" | "done" = "none";

  const flush = () => {
    if (!command) return;
    if (request || response) parser.ingest({ command, request, response });
    command = "";
    request = undefined;
    response = undefined;
    state = "none";
  };

  for (const rawLine of textValue.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (line.startsWith("API Command: ")) {
      flush();
      command = line.slice("API Command: ".length).split(" - ", 1)[0].trim();
      state = "cmd";
      continue;
    }
    if (line.startsWith("Request:")) {
      state = "req";
      continue;
    }
    if (line.startsWith("Response:")) {
      state = "resp";
      continue;
    }
    if (!line.trim()) continue;
    try {
      if (state === "req") {
        request = JSON.parse(line);
        state = "done";
      } else if (state === "resp") {
        response = JSON.parse(line);
        state = "done";
      }
    } catch {
      // 單行壞掉就略過，不影響其他區塊
    }
  }
  flush();
  return { battles: parser.result(), commands: parser.commands, blocks: parser.blocks };
}

/** 逐行讀取 full_log.txt，避免一次載入上百 MB */
export async function readSiegeLogFile(
  file: File,
  onProgress?: (readBytes: number, totalBytes: number, found: number) => void,
): Promise<SiegeLogParseResult> {
  const parser = new SiegeLogParser();
  let command = "";
  let request: any;
  let response: any;
  let state: "none" | "cmd" | "req" | "resp" | "done" = "none";
  let read = 0;

  const flush = () => {
    if (!command) return;
    if (request || response) parser.ingest({ command, request, response });
    command = "";
    request = undefined;
    response = undefined;
    state = "none";
  };

  const handleLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, "");
    if (line.startsWith("API Command: ")) {
      flush();
      command = line.slice("API Command: ".length).split(" - ", 1)[0].trim();
      state = "cmd";
      return;
    }
    if (line.startsWith("Request:")) {
      state = "req";
      return;
    }
    if (line.startsWith("Response:")) {
      state = "resp";
      return;
    }
    if (!line.trim()) return;
    try {
      if (state === "req") {
        request = JSON.parse(line);
        state = "done";
      } else if (state === "resp") {
        response = JSON.parse(line);
        state = "done";
      }
    } catch {
      // 略過壞行
    }
  };

  const decoder = new TextDecoder();
  const reader = file.stream().getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value?.byteLength ?? 0;
    buf += decoder.decode(value, { stream: true });
    let idx = buf.indexOf("\n");
    while (idx >= 0) {
      handleLine(buf.slice(0, idx));
      buf = buf.slice(idx + 1);
      idx = buf.indexOf("\n");
    }
    onProgress?.(read, file.size, parser.battles.size);
  }
  if (buf.trim()) handleLine(buf);
  flush();
  onProgress?.(file.size, file.size, parser.battles.size);
  return { battles: parser.result(), commands: parser.commands, blocks: parser.blocks };
}

// ── 本機暫存（未登入或不想上傳時使用） ─────────────────────

export async function loadLocalSiegeBattles(): Promise<SiegeBattle[]> {
  try {
    const stored = await get<SiegeBattle[]>(LOCAL_KEY);
    if (!Array.isArray(stored)) return [];
    // 舊版外掛曾把 match_score_increment 當成獎牌存進來；重新正規化會丟掉沒有
    // `medal` 來源標記的 increment，避免本機一直顯示錯誤的賽季獎牌。
    const normalized = stored
      .map((row) => normalizeSiegeBattle(row))
      .filter((row): row is SiegeBattle => Boolean(row && row.uid));
    return mergeSiegeBattles(normalized);
  } catch {
    return [];
  }
}

export async function saveLocalSiegeBattles(battles: SiegeBattle[]): Promise<void> {
  await set(LOCAL_KEY, mergeSiegeBattles(battles));
}

export async function clearLocalSiegeBattles(): Promise<void> {
  await del(LOCAL_KEY);
}

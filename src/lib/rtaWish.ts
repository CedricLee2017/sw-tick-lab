/**
 * RTA Deck「配裝條件」與同時配符求解器。
 *
 * 使用者在常用魔靈池替每隻魔靈設定：
 * - 符文組合（4 件套＋2 件套，或三個 2 件套；可選「不限」）
 * - 2 / 4 / 6 號主屬性（最多各 2 個可接受）
 * - 副屬性權重 1–3（3 = 必須：六顆符文至少一顆要帶這個副屬性；1、2 是加分比重）
 * - 面板下限（速度、體力、攻擊、防禦、暴率、暴傷、命中、抵抗）
 *
 * 求解流程：
 *   1. 每隻先選出「哪個位置要放哪個套裝」的最佳配置（依符文池可用數量挑最寬鬆的排法）。
 *   2. 每隻用自己的候選符文做 Beam Search，先單獨測試是否做得到（同時得到自己的最佳加權副屬性分數）。
 *   3. 把做得到的魔靈依「候選符文越少越先配」的順序，逐隻從尚未被用的符文挑最佳組合。
 *   4. 聯合改良：反覆 (a) 放掉某隻的六顆符文重新搜尋最佳組合 (b) 同位置的替換／兩隻互換符文，
 *      每次只接受能讓「全體」目標變好的移動（先滿足面板下限與必備副屬性，再最大化加權副屬性分）。
 *   5. 輸出每隻的達成狀態、缺少的條件與最終配裝。
 *
 * 這是啟發式最佳化（不是整數規劃證明）；找不到完全達成時會回報最佳努力結果與差多少。
 */
import type { StatKey } from "./constants";
import { RUNE_SETS, SET_BY_ID } from "./constants";
import { addArtifactToAccum, addRuneToAccum, baseStats, emptyAccum, runeScore } from "./stats";
import type { Account, Artifact, Monster, Rune, Unit } from "./types";

export interface RtaPanelStats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  cr: number;
  cd: number;
  res: number;
  acc: number;
}

export const RTA_WISH_STAT_KEYS: (keyof RtaPanelStats)[] = ["spd", "hp", "atk", "def", "cr", "cd", "acc", "res"];
export const RTA_WISH_STAT_LABEL: Record<keyof RtaPanelStats, string> = {
  spd: "速度",
  hp: "體力",
  atk: "攻擊",
  def: "防禦",
  cr: "暴擊率",
  cd: "暴擊傷害",
  acc: "效果命中",
  res: "效果抵抗",
};

/** 固定內部順序：速度、體力、攻擊、防禦、暴率、暴傷、命中、抵抗 */
const WKEYS: (keyof RtaPanelStats)[] = ["spd", "hp", "atk", "def", "cr", "cd", "acc", "res"];
const WINDEX: Record<keyof RtaPanelStats, number> = {
  spd: 0,
  hp: 1,
  atk: 2,
  def: 3,
  cr: 4,
  cd: 5,
  acc: 6,
  res: 7,
};

const VALID_FOUR_SETS = new Set(RUNE_SETS.filter((s) => s.pieces === 4).map((s) => s.id));
const VALID_TWO_SETS = new Set(
  RUNE_SETS.filter((s) => s.pieces === 2 && s.id !== 25 && s.id !== 99).map((s) => s.id),
);

export type RtaWishMode = "4+2" | "2+2+2";

export interface RtaUnitWish {
  /** 是否納入「計算」；false = 暫時不配這隻 */
  enabled: boolean;
  mode: RtaWishMode;
  /** 4 件套（0 = 不限）；mode = "4+2" 時使用 */
  set4: number;
  /** 2 件套（0 = 不限）；mode = "4+2" 時使用，也作為 "2+2+2" 的第一組 */
  set2: number;
  /** "2+2+2" 的第二、三組 2 件套（0 = 不限；可與其他組重複，例如三意志） */
  set2b: number;
  set2c: number;
  /** 2/4/6 號可接受的主屬性 type id（最多 2 個；空 = 不限） */
  mains: { 2: number[]; 4: number[]; 6: number[] };
  /** 副屬性權重 0–3；3 = 必須（六顆符文至少一顆帶這個副屬性） */
  subWeights: Partial<Record<StatKey, number>>;
  /** 面板下限（0／未設定 = 不限） */
  min: Partial<Record<StatKey, number>>;
}

export interface RtaWishMissMin {
  type: "min";
  key: keyof RtaPanelStats;
  required: number;
  actual: number;
}
export interface RtaWishMissSub {
  type: "sub";
  key: keyof RtaPanelStats;
}
export interface RtaWishMissLayout {
  type: "layout";
  detail: string;
}
export interface RtaWishMissChain {
  type: "chain";
  detail: string;
}
export type RtaWishMiss = RtaWishMissMin | RtaWishMissSub | RtaWishMissLayout | RtaWishMissChain;

/** 速度鏈中某一隻魔靈的面板速度限制（0 = 不限） */
export interface RtaWishUnitSpeedLimit {
  min: number;
  max: number;
}

/** 速度鏈設定：由快到慢的順序、相鄰戰鬥速度差範圍、最後一隻的速度下限、特定魔靈的面板速度限制 */
export interface RtaWishSpeedChainConfig {
  enabled: boolean;
  /** 相鄰差距下限：0（可同速）或 1（不可同速） */
  gapMin: number;
  /** 相鄰差距上限（預設 2） */
  gapMax: number;
  /** 最後一隻的輸入方式：panel = 面板總速度；bonus = 符文附加速度（+） */
  anchorMode: "panel" | "bonus";
  /** 最後一隻的速度下限（依 anchorMode） */
  anchorValue: number;
  /** 速度鏈順序（unit id，由快到慢） */
  order: number[];
  /** 被指定不列入速度鏈的魔靈（unit id；仍保留配裝條件與計算，只是不套用速度鏈條件） */
  excluded: number[];
  /** 速度鏈中特定魔靈的面板速度限制（unit id → { min, max }；0 = 不限） */
  unitLimits: Record<number, RtaWishUnitSpeedLimit>;
}

export interface RtaWishSpeedChainOptions {
  /** 由快到慢的 unit id 順序 */
  order: number[];
  gapMin: number;
  gapMax: number;
  /** 最後一隻的面板速度下限（0 = 不設） */
  lastPanelMin: number;
  /** 每隻的戰鬥速度附加量：ceil(基礎速度 ×（建築%＋隊長技%）/ 100) */
  battleBonus: Record<number, number>;
  /** 特定魔靈的面板速度限制（unit id → { min?, max? }；0／未設 = 不限） */
  unitLimits?: Record<number, { min?: number; max?: number }>;
}

export interface RtaWishPlanOptions {
  speedChain?: RtaWishSpeedChainOptions;
}

export interface RtaWishSpeedChainRow {
  unitId: number;
  name: string;
  /** 戰鬥速度（面板＋隊長／建築加成）；沒有可用配法時為 null */
  battleSpd: number | null;
  panelSpd: number | null;
  bonus: number;
  /** 與下一隻（更慢）的戰鬥速度差距；最後一隻為 null */
  gapToNext: number | null;
  gapOk: boolean;
  /** 這隻套用的面板速度下限（含最後一隻下限與個別限制；0 = 不限） */
  panelMin?: number;
  /** 這隻套用的面板速度上限（0 = 不限） */
  panelMax?: number;
  /** 面板速度是否在限制範圍內（未設定限制時為 true） */
  speedOk?: boolean;
}

export interface RtaWishSpeedChainResult {
  enabled: boolean;
  ok: boolean;
  gapMin: number;
  gapMax: number;
  /** 最後一隻的面板速度下限 */
  lastPanelMin: number;
  /** 最後一隻的戰鬥速度下限（面板下限＋該隻加成） */
  lastBattleMin: number;
  misses: string[];
  rows: RtaWishSpeedChainRow[];
}

export type RtaWishStatus = "ok" | "partial" | "impossible";

export interface RtaWishUnitResult {
  unitId: number;
  master: number;
  name: string;
  status: RtaWishStatus;
  /** 不考慮其他魔靈搶符文時，單獨是否做得到 */
  standaloneOk: boolean;
  /** 新配裝（位置 1..6 的符文 id；沒有可用配法時為空陣列） */
  runeIds: number[];
  /** 實際面板（RTA：符文＋神器，不含建築與隊長） */
  stats: RtaPanelStats | null;
  /** 沒達成的條件 */
  misses: RtaWishMiss[];
  /** 加權副屬性原始分數 */
  softScore: number;
  /** 相對自己單獨最佳的比例（0–1） */
  relativeScore: number;
}

export interface RtaWishPlanResult {
  units: RtaWishUnitResult[];
  configuredCount: number;
  okCount: number;
  partialCount: number;
  impossibleCount: number;
  allOk: boolean;
  poolSize: number;
  elapsedMs: number;
  warnings: string[];
  /** 有啟用速度鏈時才會回傳 */
  speedChain?: RtaWishSpeedChainResult;
}

/** 已儲存的計算結果快照（可之後再打開查看；跟著 RTA Deck 一起本機與雲端保存）。 */
export interface RtaWishSavedPlan {
  id: string;
  savedAt: number;
  /** 計算當時這批魔靈的配裝條件快照（unitId → 條件），用來重現條件欄 */
  wishes: Record<number, RtaUnitWish>;
  result: RtaWishPlanResult;
}

/** 每個 RTA Deck 最多保留幾筆已儲存結果（最新在前） */
export const RTA_WISH_SAVED_PLANS_MAX = 8;

export function createRtaWishSavedPlanId(): string {
  return `wish_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const clampInt = (value: unknown, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
};

const finiteOr = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const finiteOrNull = (value: unknown): number | null => {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** 建立預設的空白速度鏈設定（預設不啟用；差距 0–2；最後一隻以面板速度為準）。 */
export function createEmptyRtaWishSpeedChain(): RtaWishSpeedChainConfig {
  return {
    enabled: false,
    gapMin: 0,
    gapMax: 2,
    anchorMode: "panel",
    anchorValue: 0,
    order: [],
    excluded: [],
    unitLimits: {},
  };
}

/** 清理速度鏈設定（本機儲存讀取用）。 */
export function cleanRtaWishSpeedChain(raw: unknown): RtaWishSpeedChainConfig {
  const base = createEmptyRtaWishSpeedChain();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const gapMin = clampInt(r.gapMin, 0, 1);
  let gapMax = clampInt(r.gapMax, 0, 10);
  if (gapMax <= 0) gapMax = 2;
  if (gapMax < gapMin) gapMax = gapMin;
  const order = Array.isArray(r.order)
    ? [
        ...new Set(
          (r.order as unknown[])
            .map((v) => Math.round(Number(v)))
            .filter((v) => Number.isInteger(v) && v !== 0),
        ),
      ]
    : [];
  const excluded = Array.isArray(r.excluded)
    ? [
        ...new Set(
          (r.excluded as unknown[])
            .map((v) => Math.round(Number(v)))
            .filter((v) => Number.isInteger(v) && v > 0),
        ),
      ]
    : [];
  const unitLimits: Record<number, RtaWishUnitSpeedLimit> = {};
  if (r.unitLimits && typeof r.unitLimits === "object" && !Array.isArray(r.unitLimits)) {
    let count = 0;
    for (const [key, value] of Object.entries(r.unitLimits as Record<string, unknown>)) {
      if (count >= 100) break;
      const uid = Number(key);
      if (!Number.isInteger(uid) || uid === 0) continue;
      if (!value || typeof value !== "object") continue;
      const entry = value as Record<string, unknown>;
      const min = clampInt(entry.min, 0, 100_000);
      const max = clampInt(entry.max, 0, 100_000);
      if (min === 0 && max === 0) continue;
      unitLimits[uid] = { min, max };
      count++;
    }
  }
  return {
    enabled: r.enabled === true,
    gapMin,
    gapMax,
    anchorMode: r.anchorMode === "bonus" ? "bonus" : "panel",
    anchorValue: clampInt(r.anchorValue, 0, 100_000),
    order,
    excluded,
    unitLimits,
  };
}

function pickSet(value: unknown, valid: Set<number>): number {
  const n = Math.round(Number(value));
  return valid.has(n) ? n : 0;
}

/** 建立空白的配裝條件。 */
export function createEmptyRtaWish(): RtaUnitWish {
  return {
    enabled: true,
    mode: "4+2",
    set4: 0,
    set2: 0,
    set2b: 0,
    set2c: 0,
    mains: { 2: [], 4: [], 6: [] },
    subWeights: {},
    min: {},
  };
}

/** 清理從本機儲存讀到的資料；壞資料回傳 null。 */
export function cleanRtaUnitWish(raw: unknown): RtaUnitWish | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const mode: RtaWishMode = r.mode === "2+2+2" ? "2+2+2" : "4+2";
  const rawMains = (r.mains && typeof r.mains === "object" ? r.mains : {}) as Record<string, unknown>;
  const cleanMain = (slot: 2 | 4 | 6): number[] => {
    const list = Array.isArray(rawMains[slot]) ? (rawMains[slot] as unknown[]) : [];
    const out: number[] = [];
    for (const value of list) {
      const n = clampInt(value, 0, 12);
      if (n > 0 && !out.includes(n)) out.push(n);
      if (out.length >= 2) break;
    }
    return out;
  };
  const subWeights: Partial<Record<StatKey, number>> = {};
  const rawSubWeights = (r.subWeights && typeof r.subWeights === "object" ? r.subWeights : {}) as Record<string, unknown>;
  for (const key of WKEYS as StatKey[]) {
    const n = clampInt(rawSubWeights[key], 0, 3);
    if (n > 0) subWeights[key] = n;
  }
  const min: Partial<Record<StatKey, number>> = {};
  const rawMin = (r.min && typeof r.min === "object" ? r.min : {}) as Record<string, unknown>;
  for (const key of WKEYS as StatKey[]) {
    const n = clampInt(rawMin[key], 0, 10_000_000);
    if (n > 0) min[key] = n;
  }
  return {
    enabled: r.enabled !== false,
    mode,
    set4: pickSet(r.set4, VALID_FOUR_SETS),
    set2: pickSet(r.set2, VALID_TWO_SETS),
    set2b: pickSet(r.set2b, VALID_TWO_SETS),
    set2c: pickSet(r.set2c, VALID_TWO_SETS),
    mains: { 2: cleanMain(2), 4: cleanMain(4), 6: cleanMain(6) },
    subWeights,
    min,
  };
}

const WISH_STAT_KEY_SET = new Set<string>(RTA_WISH_STAT_KEYS);

function cleanWishSavedStats(raw: unknown): RtaPanelStats | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out = {} as RtaPanelStats;
  for (const key of RTA_WISH_STAT_KEYS) {
    const n = Number(r[key]);
    if (!Number.isFinite(n)) return null;
    out[key] = n;
  }
  return out;
}

function cleanWishSavedMiss(raw: unknown): RtaWishMiss | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.type === "min") {
    const key = String(r.key);
    if (!WISH_STAT_KEY_SET.has(key)) return null;
    return {
      type: "min",
      key: key as keyof RtaPanelStats,
      required: finiteOr(r.required, 0),
      actual: finiteOr(r.actual, 0),
    };
  }
  if (r.type === "sub") {
    const key = String(r.key);
    if (!WISH_STAT_KEY_SET.has(key)) return null;
    return { type: "sub", key: key as keyof RtaPanelStats };
  }
  if (r.type === "layout" || r.type === "chain") {
    return { type: r.type, detail: String(r.detail ?? "").slice(0, 500) };
  }
  return null;
}

function cleanWishSavedUnit(raw: unknown): RtaWishUnitResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const unitId = Math.round(finiteOr(r.unitId, 0));
  if (unitId === 0) return null;
  const status =
    r.status === "ok" || r.status === "partial" || r.status === "impossible" ? r.status : "impossible";
  const runeIds = (Array.isArray(r.runeIds) ? r.runeIds : [])
    .map((v) => Math.round(Number(v)))
    .filter((v) => Number.isInteger(v) && v > 0)
    .slice(0, 6);
  const misses = (Array.isArray(r.misses) ? r.misses : [])
    .map(cleanWishSavedMiss)
    .filter((m): m is RtaWishMiss => !!m)
    .slice(0, 50);
  return {
    unitId,
    master: Math.round(finiteOr(r.master, 0)),
    name: String(r.name ?? "").slice(0, 80),
    status,
    standaloneOk: r.standaloneOk === true,
    runeIds,
    stats: cleanWishSavedStats(r.stats),
    misses,
    softScore: finiteOr(r.softScore, 0),
    relativeScore: finiteOr(r.relativeScore, 0),
  };
}

function cleanWishSavedSpeedChain(raw: unknown): RtaWishSpeedChainResult | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const rows: RtaWishSpeedChainRow[] = [];
  if (Array.isArray(r.rows)) {
    for (const item of r.rows) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const unitId = Math.round(finiteOr(row.unitId, 0));
      if (unitId === 0) continue;
      const hasPanelMin = row.panelMin != null;
      const hasPanelMax = row.panelMax != null;
      const panelMin = clampInt(row.panelMin, 0, 100_000);
      const panelMax = clampInt(row.panelMax, 0, 100_000);
      rows.push({
        unitId,
        name: String(row.name ?? "").slice(0, 80),
        battleSpd: finiteOrNull(row.battleSpd),
        panelSpd: finiteOrNull(row.panelSpd),
        bonus: Math.round(finiteOr(row.bonus, 0)),
        gapToNext: finiteOrNull(row.gapToNext),
        gapOk: row.gapOk === true,
        ...(hasPanelMin ? { panelMin } : {}),
        ...(hasPanelMax ? { panelMax } : {}),
        ...(typeof row.speedOk === "boolean" ? { speedOk: row.speedOk } : {}),
      });
    }
  }
  const gapMin = clampInt(r.gapMin, 0, 10);
  const gapMax = Math.max(gapMin, clampInt(r.gapMax, 0, 10));
  return {
    enabled: r.enabled !== false,
    ok: r.ok === true,
    gapMin,
    gapMax,
    lastPanelMin: clampInt(r.lastPanelMin, 0, 100_000),
    lastBattleMin: clampInt(r.lastBattleMin, 0, 100_000),
    misses: (Array.isArray(r.misses) ? r.misses : []).map((m) => String(m)).slice(0, 100),
    rows,
  };
}

function cleanWishSavedResult(raw: unknown): RtaWishPlanResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.units)) return null;
  const units = r.units
    .map(cleanWishSavedUnit)
    .filter((u): u is RtaWishUnitResult => !!u);
  if (units.length === 0) return null;
  const okCount = units.filter((u) => u.status === "ok").length;
  const partialCount = units.filter((u) => u.status === "partial").length;
  const impossibleCount = units.filter((u) => u.status === "impossible").length;
  const speedChain = cleanWishSavedSpeedChain(r.speedChain);
  return {
    units,
    configuredCount: units.length,
    okCount,
    partialCount,
    impossibleCount,
    allOk: okCount === units.length,
    poolSize: clampInt(r.poolSize, 0, 1_000_000),
    elapsedMs: clampInt(r.elapsedMs, 0, 3_600_000),
    warnings: (Array.isArray(r.warnings) ? r.warnings : []).map((w) => String(w)).slice(0, 50),
    ...(speedChain && speedChain.rows.length > 0 ? { speedChain } : {}),
  };
}

function cleanRtaWishSavedPlan(raw: unknown): RtaWishSavedPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const result = cleanWishSavedResult(r.result);
  if (!result) return null;
  const wishes: Record<number, RtaUnitWish> = {};
  if (r.wishes && typeof r.wishes === "object") {
    for (const [key, value] of Object.entries(r.wishes as Record<string, unknown>)) {
      const uid = Number(key);
      if (!Number.isInteger(uid) || uid === 0) continue;
      const wish = cleanRtaUnitWish(value);
      if (wish) wishes[uid] = wish;
    }
  }
  const id = typeof r.id === "string" && r.id ? r.id.slice(0, 80) : createRtaWishSavedPlanId();
  const savedAt = Math.round(finiteOr(r.savedAt, 0)) || Date.now();
  return { id, savedAt, wishes, result };
}

/** 清理從本機／雲端讀到的已儲存計算結果（壞資料丟棄，最多保留最新 8 筆）。 */
export function cleanRtaWishSavedPlans(raw: unknown): RtaWishSavedPlan[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RtaWishSavedPlan[] = [];
  for (const item of raw) {
    const plan = cleanRtaWishSavedPlan(item);
    if (!plan || seen.has(plan.id)) continue;
    seen.add(plan.id);
    out.push(plan);
  }
  out.sort((a, b) => b.savedAt - a.savedAt);
  return out.slice(0, RTA_WISH_SAVED_PLANS_MAX);
}

/** 這隻的設定是否有任何條件（套裝／主屬性／副屬性權重／面板下限）。 */
export function rtaWishHasRequirements(wish: RtaUnitWish | undefined | null): boolean {
  if (!wish) return false;
  if (wish.mode === "4+2") {
    if (wish.set4 > 0 || wish.set2 > 0) return true;
  } else if (wish.set2 > 0 || wish.set2b > 0 || wish.set2c > 0) return true;
  if (wish.mains[2].length > 0 || wish.mains[4].length > 0 || wish.mains[6].length > 0) return true;
  for (const key of WKEYS) {
    if ((wish.subWeights[key] ?? 0) > 0) return true;
    if ((wish.min[key] ?? 0) > 0) return true;
  }
  return false;
}

/** 這隻是否要納入計算（啟用且有設定至少一個條件）。 */
export function rtaWishIsActive(wish: RtaUnitWish | undefined | null): boolean {
  return !!wish && wish.enabled && rtaWishHasRequirements(wish);
}

/** 給池子卡片／結果表顯示的套裝摘要，例如「暴走4＋意志2」「意志×3」。 */
export function rtaWishSetSummary(wish: RtaUnitWish): string {
  const nameOf = (id: number) => SET_BY_ID[id]?.name ?? `套裝${id}`;
  if (wish.mode === "4+2") {
    const s4 = wish.set4 > 0 ? `${nameOf(wish.set4)}×4` : "4件不限";
    const s2 = wish.set2 > 0 ? `${nameOf(wish.set2)}×2` : "2件不限";
    return `${s4}＋${s2}`;
  }
  const counts = new Map<number, number>();
  let wild = 0;
  for (const set of [wish.set2, wish.set2b, wish.set2c]) {
    if (set > 0) counts.set(set, (counts.get(set) ?? 0) + 1);
    else wild += 1;
  }
  const parts: string[] = [];
  for (const [set, n] of counts) parts.push(`${nameOf(set)}×${n * 2}`);
  if (wild > 0) parts.push(`不限×${wild * 2}`);
  return parts.join("＋") || "不限";
}

/** 配裝條件的主屬性摘要（只列 2/4/6 有指定的位置）。 */
export function rtaWishMainSummary(wish: RtaUnitWish): string {
  const labelOf = (t: number) => {
    const labels: Record<number, string> = {
      1: "固定體力",
      2: "體力%",
      3: "固定攻擊",
      4: "攻擊%",
      5: "固定防禦",
      6: "防禦%",
      8: "速度",
      9: "暴擊率",
      10: "暴擊傷害",
      11: "效果抵抗",
      12: "效果命中",
    };
    return labels[t] ?? `屬性${t}`;
  };
  const parts: string[] = [];
  for (const slot of [2, 4, 6] as const) {
    const list = wish.mains[slot];
    if (list.length > 0) parts.push(`${slot}號${list.map(labelOf).join("/")}`);
  }
  return parts.join("・") || "主屬性不限";
}

// ─────────────────────────────────────────────────────────────
// 求解器
// ─────────────────────────────────────────────────────────────

const ACC_FIELDS = [
  "pctHp",
  "flatHp",
  "pctAtk",
  "flatAtk",
  "pctDef",
  "flatDef",
  "flatSpd",
  "flatCr",
  "flatCd",
  "flatRes",
  "flatAcc",
] as const;
const VEC = ACC_FIELDS.length;

/** 副屬性 type id → WKEYS index（只計百分比三圍，固定值不列入權重） */
const SUB_INDEX_BY_TYPE: Record<number, number> = {
  8: 0, // 速度
  2: 1, // 體力%
  4: 2, // 攻擊%
  6: 3, // 防禦%
  9: 4, // 暴率
  10: 5, // 暴傷
  12: 6, // 命中
  11: 7, // 抵抗
};

const LOSS_W_SEARCH = 1e9;
const LOSS_W_OBJ = 1000;
const FALLBACK_SCORE_WEIGHT = 0.005;
const EPS = 1e-9;

interface PoolData {
  runes: Rune[];
  size: number;
  slot: Int8Array;
  set: Int16Array;
  mainT: Int8Array;
  acc: Float64Array;
  subTotals: Float64Array;
  subMask: Int16Array;
  score: Float32Array;
  bySlot: number[][];
  slotTotal: number[];
  countMain: Map<number, number>[];
  countSetMain: Map<number, Map<number, number>>[];
}

interface BuildEval {
  runeIdxs: number[];
  stats: RtaPanelStats;
  subTotals: Float64Array;
  mask: number;
  loss: number;
  soft: number;
  shortfalls: { key: keyof RtaPanelStats; required: number; actual: number }[];
  missingSubs: number[];
}

interface UnitCtx {
  unitId: number;
  master: number;
  name: string;
  order: number;
  unit: Unit;
  monster: Monster;
  wish: RtaUnitWish;
  base: ReturnType<typeof baseStats>;
  artifacts: Artifact[];
  /** 神器固定值 +（固定套裝時）套裝加成 */
  baseVec: Float64Array;
  anyWildcard: boolean;
  slotSet: number[];
  allowedMains: (Set<number> | null)[];
  /** 每個位置、依此魔靈需求排序後的候選符文索引 */
  sorted: number[][];
  /** 局部搜尋用：每個位置最值得看的候選（頂端＋各條件屬性前幾名） */
  scan: number[][];
  /** 依「對面板下限的貢獻」排序的候選（只建立有下限的屬性） */
  statCands: (number[][] | null)[];
  /** 依「有無此副屬性 + 數值」排序的候選（只建立權重 3 的屬性） */
  subCands: (number[][] | null)[];
  subW: Float64Array;
  mins: Float64Array;
  minKeys: number[];
  mustSubs: number[];
  mustMask: number;
  indepSoft: number;
  standaloneOk: boolean;
  standaloneBuild: BuildEval | null;
  /** 目前 RTA 配裝（如果它剛好符合條件，可當成保底解） */
  seedIdx: number[] | null;
  seedBuild: BuildEval | null;
  layoutError: string | null;
  scarcity: number;
  /** 戰鬥速度附加量：ceil(基礎速度 ×（速度建築%＋隊長技%）/ 100) */
  battleBonus: number;
  /** 速度鏈用：每個位置依速度貢獻排序的候選（只在啟用速度鏈時建立） */
  speedCands: number[][];
  /** 速度鏈的個別面板速度下限（0 = 不限；不含最後一隻 anchor） */
  panelSpeedMin: number;
  /** 速度鏈的個別面板速度上限（0 = 不限） */
  panelSpeedMax: number;
}

interface BeamState {
  /** 長度 6，索引 slot-1；未選的位置為 -1 */
  idxs: Int32Array;
  acc: Float64Array;
  subTotals: Float64Array;
  mask: number;
  scoreSum: number;
  value: number;
}

function artifactsOf(account: Account, unitId: number): Artifact[] {
  const ids = account.rta?.loadouts?.[unitId]?.artifacts ?? [];
  if (ids.length === 0) return [];
  const map = new Map(account.artifacts.map((a) => [a.id, a]));
  return ids.map((id) => map.get(id)).filter((a): a is Artifact => !!a);
}

function buildPool(account: Account): PoolData {
  const runes = account.runes.filter(
    (r) => r && r.slot >= 1 && r.slot <= 6 && r.set !== 25 && r.set !== 99 && !!SET_BY_ID[r.set],
  );
  const size = runes.length;
  const slot = new Int8Array(size);
  const set = new Int16Array(size);
  const mainT = new Int8Array(size);
  const acc = new Float64Array(size * VEC);
  const subTotals = new Float64Array(size * WKEYS.length);
  const subMask = new Int16Array(size);
  const score = new Float32Array(size);
  const bySlot: number[][] = [Array(0), [], [], [], [], [], []];
  const countMain: Map<number, number>[] = [new Map(), new Map(), new Map(), new Map(), new Map(), new Map(), new Map()];
  const countSetMain: Map<number, Map<number, number>>[] = [
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  ];
  const inc = (map: Map<number, number>, key: number) => map.set(key, (map.get(key) ?? 0) + 1);
  for (let i = 0; i < size; i++) {
    const rune = runes[i];
    slot[i] = rune.slot;
    set[i] = rune.set;
    mainT[i] = rune.main.t;
    const a = emptyAccum();
    addRuneToAccum(a, rune, true);
    const base = i * VEC;
    for (let k = 0; k < VEC; k++) acc[base + k] = a[ACC_FIELDS[k]];
    const sBase = i * WKEYS.length;
    const addSub = (t: number, value: number) => {
      const idx = SUB_INDEX_BY_TYPE[t];
      if (idx == null || !(value > 0)) return;
      subTotals[sBase + idx] += value;
    };
    if (rune.prefix?.t) addSub(rune.prefix.t, rune.prefix.v);
    for (const sub of rune.subs) addSub(sub.t, sub.v + (sub.g ?? 0));
    let mask = 0;
    for (let k = 0; k < WKEYS.length; k++) if (subTotals[sBase + k] > 0) mask |= 1 << k;
    subMask[i] = mask;
    score[i] = runeScore(rune, true);
    bySlot[rune.slot].push(i);
    inc(countMain[rune.slot], rune.main.t);
    let sm = countSetMain[rune.slot].get(rune.set);
    if (!sm) {
      sm = new Map();
      countSetMain[rune.slot].set(rune.set, sm);
    }
    inc(sm, rune.main.t);
  }
  const slotTotal = [0, 0, 0, 0, 0, 0, 0];
  for (let s = 1; s <= 6; s++) slotTotal[s] = bySlot[s].length;
  return { runes, size, slot, set, mainT, acc, subTotals, subMask, score, bySlot, slotTotal, countMain, countSetMain };
}

function statsFromAcc(base: ReturnType<typeof baseStats>, acc: ArrayLike<number>): RtaPanelStats {
  return {
    hp: base.hp + Math.ceil((base.hp * acc[0]) / 100) + acc[1],
    atk: base.atk + Math.ceil((base.atk * acc[2]) / 100) + acc[3],
    def: base.def + Math.ceil((base.def * acc[4]) / 100) + acc[5],
    spd: base.spd + acc[6],
    cr: Math.min(100, base.cr + acc[7]),
    cd: base.cd + acc[8],
    res: Math.min(100, base.res + acc[9]),
    acc: Math.min(100, base.acc + acc[10]),
  };
}

function setBonusVector(slotSet: number[], baseSpd: number): Float64Array {
  const out = new Float64Array(VEC);
  const counts = new Map<number, number>();
  for (let s = 1; s <= 6; s++) {
    const id = slotSet[s];
    if (id > 0) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const [setId, count] of counts) {
    const def = SET_BY_ID[setId];
    if (!def || !def.stat || !def.value) continue;
    const times = Math.floor(count / def.pieces);
    if (times <= 0) continue;
    const total = def.value * times;
    switch (def.stat) {
      case "hp":
        out[0] += total;
        break;
      case "atk":
        out[2] += total;
        break;
      case "def":
        out[4] += total;
        break;
      case "spd":
        out[6] += Math.ceil((baseSpd * total) / 100);
        break;
      case "cr":
        out[7] += total;
        break;
      case "cd":
        out[8] += total;
        break;
      case "res":
        out[9] += total;
        break;
      case "acc":
        out[10] += total;
        break;
      default:
        break;
    }
  }
  return out;
}

function allowedMainsOf(wish: RtaUnitWish, slot: number): Set<number> | null {
  if (slot !== 2 && slot !== 4 && slot !== 6) return null;
  const list = (wish.mains[slot as 2 | 4 | 6] ?? []).filter((v) => v > 0);
  return list.length > 0 ? new Set(list) : null;
}

/** 列出這隻所有合法的「位置 → 套裝」排法，並依可用符文數（最缺的位置優先）由多到少排序。 */
function layoutCandidates(
  pool: PoolData,
  wish: RtaUnitWish,
  allowedMains: (Set<number> | null)[],
): { slotSet: number[]; counts: number[]; score: number }[] {
  const s4 = wish.mode === "4+2" && VALID_FOUR_SETS.has(wish.set4) ? wish.set4 : 0;
  const s2 = VALID_TWO_SETS.has(wish.set2) ? wish.set2 : 0;
  const s2b = VALID_TWO_SETS.has(wish.set2b) ? wish.set2b : 0;
  const s2c = VALID_TWO_SETS.has(wish.set2c) ? wish.set2c : 0;

  const patterns: number[][] = [];
  const seen = new Set<string>();
  const addPattern = (p: number[]) => {
    const key = p.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    patterns.push(p);
  };
  if (wish.mode === "4+2") {
    if (s4 === 0 && s2 === 0) addPattern([0, 0, 0, 0, 0, 0, 0]);
    else {
      for (let a = 1; a <= 6; a++) {
        for (let b = a + 1; b <= 6; b++) {
          const p = [0, s4, s4, s4, s4, s4, s4];
          p[a] = s2;
          p[b] = s2;
          addPattern(p);
        }
      }
    }
  } else {
    const groups = [s2, s2b, s2c];
    if (groups.every((g) => g === 0)) addPattern([0, 0, 0, 0, 0, 0, 0]);
    else {
      for (let a = 1; a <= 6; a++) {
        for (let b = a + 1; b <= 6; b++) {
          const rest = [1, 2, 3, 4, 5, 6].filter((x) => x !== a && x !== b);
          for (let ci = 0; ci < 4; ci++) {
            for (let di = ci + 1; di < 4; di++) {
              const p = [0, 0, 0, 0, 0, 0, 0];
              p[a] = groups[0];
              p[b] = groups[0];
              const c = rest[ci];
              const dd = rest[di];
              p[c] = groups[1];
              p[dd] = groups[1];
              for (const r of rest) if (r !== c && r !== dd) p[r] = groups[2];
              addPattern(p);
            }
          }
        }
      }
    }
  }

  const slotCount = (slot: number, setId: number): number => {
    const mains = allowedMains[slot];
    if (setId === 0) {
      if (!mains) return pool.slotTotal[slot];
      let n = 0;
      for (const t of mains) n += pool.countMain[slot].get(t) ?? 0;
      return n;
    }
    const sm = pool.countSetMain[slot].get(setId);
    if (!sm) return 0;
    if (!mains) {
      let n = 0;
      for (const c of sm.values()) n += c;
      return n;
    }
    let n = 0;
    for (const t of mains) n += sm.get(t) ?? 0;
    return n;
  };

  const out: { slotSet: number[]; counts: number[]; score: number }[] = [];
  for (const p of patterns) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    let ok = true;
    let minCount = Infinity;
    let sum = 0;
    for (let s = 1; s <= 6; s++) {
      const c = slotCount(s, p[s]);
      if (c <= 0) {
        ok = false;
        break;
      }
      counts[s] = c;
      if (c < minCount) minCount = c;
      sum += c;
    }
    if (!ok) continue;
    out.push({ slotSet: p, counts, score: minCount * 1e9 + sum });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

const SLOT_ORDER = [2, 4, 6, 1, 3, 5];

/**
 * 同時為多隻魔靈解決配裝條件。
 * @param unitIds 要納入考慮的魔靈（依常用魔靈池順序）；只有「啟用且有設定條件」的會進入結果。
 * @param wishes unitId → 條件
 * @param options 速度鏈等額外條件
 */
export function planRtaWishes(
  account: Account,
  monsters: ReadonlyMap<number, Monster>,
  unitIds: number[],
  wishes: Record<number, RtaUnitWish>,
  options: RtaWishPlanOptions = {},
): RtaWishPlanResult {
  const t0 = Date.now();
  const rawChain = options.speedChain;
  const chainOpt =
    rawChain && Array.isArray(rawChain.order) && rawChain.order.length > 0 ? rawChain : undefined;
  const chainRequested = !!chainOpt;
  const pool = buildPool(account);
  if (pool.size === 0) throw new Error("存檔中找不到可用的符文。");
  const unitMap = new Map(account.units.map((u) => [u.id, u]));
  const idToIdx = new Map(pool.runes.map((rune, index) => [rune.id, index]));
  const warnings: string[] = [];
  const contexts: UnitCtx[] = [];
  const seenUnits = new Set<number>();
  for (const unitId of unitIds) {
    if (seenUnits.has(unitId)) continue;
    seenUnits.add(unitId);
    const wish = wishes[unitId];
    if (!rtaWishIsActive(wish)) continue;
    const unit = unitMap.get(unitId);
    const monster = unit ? monsters.get(unit.master) : undefined;
    if (!unit || !monster) {
      warnings.push(`找不到魔靈（unit ${unitId}），已略過。`);
      continue;
    }
    const order = contexts.length;
    contexts.push({
      unitId,
      master: monster.id,
      name: monster.name,
      order,
      unit,
      monster,
      wish,
      base: baseStats(monster, unit.stars, unit.level),
      artifacts: artifactsOf(account, unitId),
      baseVec: new Float64Array(VEC),
      anyWildcard: false,
      slotSet: [0, 0, 0, 0, 0, 0, 0],
      allowedMains: [null, null, null, null, null, null, null],
      sorted: [Array(0), [], [], [], [], [], []],
      scan: [Array(0), [], [], [], [], [], []],
      statCands: [null, null, null, null, null, null, null],
      subCands: [null, null, null, null, null, null, null],
      subW: new Float64Array(WKEYS.length),
      mins: new Float64Array(WKEYS.length),
      minKeys: [],
      mustSubs: [],
      mustMask: 0,
      indepSoft: 1,
      standaloneOk: false,
      standaloneBuild: null,
      seedIdx: null,
      seedBuild: null,
      layoutError: null,
      scarcity: 0,
      battleBonus: chainOpt?.battleBonus?.[unitId] ?? 0,
      speedCands: [Array(0), [], [], [], [], [], []],
      panelSpeedMin: Math.max(0, Math.round(Number(chainOpt?.unitLimits?.[unitId]?.min) || 0)),
      panelSpeedMax: Math.max(0, Math.round(Number(chainOpt?.unitLimits?.[unitId]?.max) || 0)),
    });
  }
  if (contexts.length === 0) {
    throw new Error("尚未設定任何魔靈的配裝條件：請先點常用魔靈池的魔靈圖示，設定並儲存後再按計算。");
  }

  // ── 建立每隻的條件與候選符文 ──
  for (const ctx of contexts) {
    const wish = ctx.wish;
    for (let k = 0; k < WKEYS.length; k++) {
      const key = WKEYS[k];
      const w = Math.max(0, Math.min(3, Math.round(Number(wish.subWeights[key] ?? 0))));
      ctx.subW[k] = w;
      const m = Math.max(0, Math.round(Number(wish.min[key] ?? 0)));
      ctx.mins[k] = m;
      if (m > 0) ctx.minKeys.push(k);
      if (w >= 3) {
        ctx.mustSubs.push(k);
        ctx.mustMask |= 1 << k;
      }
    }
    for (const slot of [2, 4, 6] as const) ctx.allowedMains[slot] = allowedMainsOf(wish, slot);
  }

  /** 把某個「位置 → 套裝」排法套進 ctx：算基礎向量、候選符文排序與掃描清單。 */
  function setupLayout(ctx: UnitCtx, slotSet: number[]) {
    ctx.slotSet = slotSet.slice();
    ctx.anyWildcard = slotSet.some((set, index) => index >= 1 && index <= 6 && set === 0);

    // 神器固定值；固定套裝時先把套裝加成放進 baseVec
    const artAcc = emptyAccum();
    for (const art of ctx.artifacts) addArtifactToAccum(artAcc, art);
    const baseVec = new Float64Array(VEC);
    for (let k = 0; k < VEC; k++) baseVec[k] = artAcc[ACC_FIELDS[k]];
    if (!ctx.anyWildcard) {
      const bonus = setBonusVector(ctx.slotSet, ctx.base.spd);
      for (let k = 0; k < VEC; k++) baseVec[k] += bonus[k];
    }
    ctx.baseVec = baseVec;
    ctx.sorted = [Array(0), [], [], [], [], [], []];
    ctx.scan = [Array(0), [], [], [], [], [], []];
    ctx.statCands = [null, null, null, null, null, null, null];
    ctx.subCands = [null, null, null, null, null, null, null];
    ctx.speedCands = [Array(0), [], [], [], [], [], []];

    // 候選符文與排序：依「對下限的幫助＋加權副屬性＋符文分數」排序
    const contribOf = (ri: number, k: number): number => {
      const a = ri * VEC;
      switch (k) {
        case 0:
          return pool.acc[a + 6];
        case 1:
          return (ctx.base.hp * pool.acc[a + 0]) / 100 + pool.acc[a + 1];
        case 2:
          return (ctx.base.atk * pool.acc[a + 2]) / 100 + pool.acc[a + 3];
        case 3:
          return (ctx.base.def * pool.acc[a + 4]) / 100 + pool.acc[a + 5];
        case 4:
          return pool.acc[a + 7];
        case 5:
          return pool.acc[a + 8];
        case 6:
          return pool.acc[a + 10];
        default:
          return pool.acc[a + 9];
      }
    };
    const EXTRA_CAP = 80;
    for (let slot = 1; slot <= 6; slot++) {
      const reqSet = ctx.slotSet[slot];
      const mainReq = ctx.allowedMains[slot];
      const list: number[] = [];
      for (const ri of pool.bySlot[slot]) {
        if (reqSet > 0 && pool.set[ri] !== reqSet) continue;
        if (mainReq && !mainReq.has(pool.mainT[ri])) continue;
        list.push(ri);
      }
      const rank = new Map<number, number>();
      for (const ri of list) {
        let help = 0;
        for (const k of ctx.minKeys) help += contribOf(ri, k) / Math.max(1, ctx.mins[k]);
        const s = ri * WKEYS.length;
        let wsub = 0;
        for (let k = 0; k < WKEYS.length; k++) wsub += ctx.subW[k] * pool.subTotals[s + k];
        rank.set(ri, help * 300 + wsub + pool.score[ri] * 0.05);
      }
      list.sort((x, y) => (rank.get(y) ?? 0) - (rank.get(x) ?? 0));
      ctx.sorted[slot] = list;

      if (chainRequested) {
        // 速度鏈需要各種速度的符文（快、中、慢）都能進入候選：依速度排序存起來，取用時等距抽樣
        ctx.speedCands[slot] = list.slice().sort((x, y) => pool.acc[y * VEC + 6] - pool.acc[x * VEC + 6]);
      }

      if (ctx.minKeys.length > 0) {
        const statArrays: number[][] = [];
        for (const k of ctx.minKeys) {
          statArrays[k] = list
            .slice()
            .sort((x, y) => contribOf(y, k) - contribOf(x, k))
            .slice(0, EXTRA_CAP);
        }
        ctx.statCands[slot] = statArrays;
      }
      if (ctx.mustSubs.length > 0) {
        const subArrays: number[][] = [];
        for (const k of ctx.mustSubs) {
          const subVal = (ri: number) =>
            ((pool.subMask[ri] & (1 << k)) !== 0 ? 1e6 : 0) + pool.subTotals[ri * WKEYS.length + k];
          subArrays[k] = list
            .slice()
            .sort((x, y) => subVal(y) - subVal(x))
            .slice(0, EXTRA_CAP);
        }
        ctx.subCands[slot] = subArrays;
      }
    }

    // 局部搜尋與 Beam 的候選：主排序前 K 名＋各條件屬性前 E 名
    const K_SCAN = 36;
    const E_SCAN = 2;
    for (let slot = 1; slot <= 6; slot++) {
      const list = ctx.sorted[slot];
      const scan: number[] = [];
      const seen = new Set<number>();
      for (const ri of list) {
        if (scan.length >= K_SCAN) break;
        scan.push(ri);
        seen.add(ri);
      }
      const addExtras = (arr: number[] | undefined, count = E_SCAN) => {
        if (!arr) return;
        let added = 0;
        for (const ri of arr) {
          if (seen.has(ri)) continue;
          seen.add(ri);
          scan.push(ri);
          added++;
          if (added >= count) break;
        }
      };
      for (const k of ctx.minKeys) addExtras(ctx.statCands[slot]?.[k]);
      for (const k of ctx.mustSubs) addExtras(ctx.subCands[slot]?.[k]);
      if (chainRequested) {
        // 速度候選：在速度排序清單中等距抽 14 個，涵蓋快、中、慢
        const sp = stridedPicks(ctx.speedCands[slot], 14);
        for (const ri of sp) {
          if (seen.has(ri)) continue;
          seen.add(ri);
          scan.push(ri);
        }
      }
      ctx.scan[slot] = scan;
    }
    // scarcity：候選越少越優先
    ctx.scarcity =
      [1, 2, 3, 4, 5, 6].reduce((sum, s) => sum + 1 / Math.max(1, ctx.sorted[s].length), 0) * 1000 +
      [1, 2, 3, 4, 5, 6].reduce((sum, s) => sum + Math.min(200, ctx.sorted[s].length), 0);
  }

  // ── 快速數值評估 ──
  const setScratch = new Int8Array(32);

  function evalRunes(ctx: UnitCtx, idxs: ArrayLike<number>): BuildEval {
    const acc = new Float64Array(VEC);
    for (let k = 0; k < VEC; k++) acc[k] = ctx.baseVec[k];
    const subTotals = new Float64Array(WKEYS.length);
    let mask = 0;
    let scoreSum = 0;
    for (let slot = 0; slot < 6; slot++) {
      const ri = idxs[slot];
      const a = ri * VEC;
      for (let k = 0; k < VEC; k++) acc[k] += pool.acc[a + k];
      const s = ri * WKEYS.length;
      for (let k = 0; k < WKEYS.length; k++) subTotals[k] += pool.subTotals[s + k];
      mask |= pool.subMask[ri];
      scoreSum += pool.score[ri];
    }
    if (ctx.anyWildcard) {
      const touched: number[] = [];
      for (let slot = 0; slot < 6; slot++) {
        const setId = pool.set[idxs[slot]];
        if (setId >= 0 && setId < setScratch.length) {
          if (setScratch[setId] === 0) touched.push(setId);
          setScratch[setId] += 1;
        }
      }
      for (const setId of touched) {
        const count = setScratch[setId];
        setScratch[setId] = 0;
        const def = SET_BY_ID[setId];
        if (!def || !def.stat || !def.value) continue;
        const times = Math.floor(count / def.pieces);
        if (times <= 0) continue;
        const total = def.value * times;
        switch (def.stat) {
          case "hp":
            acc[0] += total;
            break;
          case "atk":
            acc[2] += total;
            break;
          case "def":
            acc[4] += total;
            break;
          case "spd":
            acc[6] += Math.ceil((ctx.base.spd * total) / 100);
            break;
          case "cr":
            acc[7] += total;
            break;
          case "cd":
            acc[8] += total;
            break;
          case "res":
            acc[9] += total;
            break;
          case "acc":
            acc[10] += total;
            break;
          default:
            break;
        }
      }
    }
    const stats = statsFromAcc(ctx.base, acc);
    const statsArr = [stats.spd, stats.hp, stats.atk, stats.def, stats.cr, stats.cd, stats.acc, stats.res];
    const shortfalls: { key: keyof RtaPanelStats; required: number; actual: number }[] = [];
    let loss = 0;
    for (const k of ctx.minKeys) {
      const required = ctx.mins[k];
      const actual = statsArr[k];
      if (actual < required) {
        loss += (required - actual) / Math.max(1, required);
        shortfalls.push({ key: WKEYS[k], required, actual });
      }
    }
    const missingSubs: number[] = [];
    for (const k of ctx.mustSubs) {
      if ((mask & (1 << k)) === 0) missingSubs.push(k);
    }
    loss += missingSubs.length;
    let soft = FALLBACK_SCORE_WEIGHT * scoreSum;
    for (let k = 0; k < WKEYS.length; k++) soft += ctx.subW[k] * subTotals[k];
    return {
      runeIdxs: [idxs[0], idxs[1], idxs[2], idxs[3], idxs[4], idxs[5]],
      stats,
      subTotals,
      mask,
      loss,
      soft,
      shortfalls,
      missingSubs,
    };
  }

  /** 部分累計（Beam 剪枝用）：忽略動態套裝加成，只用已選符文的累計值。 */
  function partialValue(ctx: UnitCtx, acc: Float64Array, subTotals: Float64Array, mask: number, scoreSum: number): number {
    const bv = ctx.baseVec;
    const base = ctx.base;
    let loss = 0;
    if (ctx.minKeys.length > 0) {
      const hp = base.hp + Math.ceil((base.hp * (bv[0] + acc[0])) / 100) + bv[1] + acc[1];
      const atk = base.atk + Math.ceil((base.atk * (bv[2] + acc[2])) / 100) + bv[3] + acc[3];
      const def = base.def + Math.ceil((base.def * (bv[4] + acc[4])) / 100) + bv[5] + acc[5];
      const spd = base.spd + bv[6] + acc[6];
      const cr = Math.min(100, base.cr + bv[7] + acc[7]);
      const cd = base.cd + bv[8] + acc[8];
      const res = Math.min(100, base.res + bv[9] + acc[9]);
      const ac = Math.min(100, base.acc + bv[10] + acc[10]);
      const vals = [spd, hp, atk, def, cr, cd, ac, res];
      for (const k of ctx.minKeys) {
        const required = ctx.mins[k];
        const actual = vals[k];
        if (actual < required) loss += (required - actual) / Math.max(1, required);
      }
    }
    for (const k of ctx.mustSubs) if ((mask & (1 << k)) === 0) loss += 1;
    let soft = FALLBACK_SCORE_WEIGHT * scoreSum;
    for (let k = 0; k < WKEYS.length; k++) soft += ctx.subW[k] * subTotals[k];
    return -LOSS_W_SEARCH * loss + soft;
  }

  interface TrimResult {
    lists: number[][]; // slot 1..6
  }

  /** 從陣列中等距挑 count 個元素（涵蓋頭尾與中間）。 */
  function stridedPicks(arr: number[], count: number): number[] {
    const n = arr.length;
    if (n === 0) return [];
    const want = Math.min(n, count);
    if (want === 1) return [arr[0]];
    const out: number[] = [];
    let last = -1;
    for (let j = 0; j < want; j++) {
      const idx = Math.round((j * (n - 1)) / (want - 1));
      if (idx !== last) out.push(arr[idx]);
      last = idx;
    }
    return out;
  }

  interface SearchOptions {
    /** 速度鏈引導：回傳這個 build 的 chain 目標加分（objective raw soft 尺度，套用於候選排序） */
    chainValue?: (panelSpd: number, battleSpd: number) => number;
  }

  /** 依指定品質，從可用（holder[ri] === -1）的符文中挑出每個位置要搜尋的候選。 */
  function trimCandidates(ctx: UnitCtx, holder: Int32Array, K: number, E: number): TrimResult {
    const lists: number[][] = [];
    for (let slot = 1; slot <= 6; slot++) {
      const out: number[] = [];
      const seen = new Set<number>();
      for (const ri of ctx.sorted[slot]) {
        if (holder[ri] !== -1) continue;
        out.push(ri);
        seen.add(ri);
        if (out.length >= K) break;
      }
      if (E > 0) {
        const addExtra = (arr: number[] | undefined | null, count = E) => {
          if (!arr) return;
          let added = 0;
          for (const ri of arr) {
            if (holder[ri] !== -1 || seen.has(ri)) continue;
            seen.add(ri);
            out.push(ri);
            added++;
            if (added >= count) break;
          }
        };
        for (const k of ctx.minKeys) addExtra(ctx.statCands[slot]?.[k]);
        for (const k of ctx.mustSubs) addExtra(ctx.subCands[slot]?.[k]);
        if (chainRequested) {
          // 速度鏈：等距抽 16 個不同速度的符文，讓 Beam 能湊出落在目標速度附近的組合
          for (const ri of stridedPicks(ctx.speedCands[slot], 16)) {
            if (holder[ri] !== -1 || seen.has(ri)) continue;
            seen.add(ri);
            out.push(ri);
          }
        }
      }
      lists.push(out);
    }
    return { lists };
  }

  /** Beam Search：為單隻找最佳 6 顆符文（只用 holder[ri] === -1 的符文）。 */
  function searchBuild(
    ctx: UnitCtx,
    holder: Int32Array,
    quality: "full" | "fast",
    opts?: SearchOptions,
  ): BuildEval | null {
    const chainValue = opts?.chainValue;
    const K = quality === "full" ? 32 : chainValue ? 26 : 22;
    const E = quality === "full" ? 5 : 3;
    const W = quality === "full" ? 56 : chainValue ? 42 : 30;
    const { lists } = trimCandidates(ctx, holder, K, E);
    for (let i = 0; i < 6; i++) if (lists[i].length === 0) return null;

    // 速度鏈引導：用每個位置候選符文平均提供多少速，估算部分組合完成後的總速度
    const remainingAvg: number[] = new Array(7).fill(0);
    if (chainValue) {
      const avgBySlot: number[] = new Array(6).fill(0);
      for (let slot = 0; slot < 6; slot++) {
        const list = lists[slot];
        let sum = 0;
        for (const ri of list) sum += pool.acc[ri * VEC + 6];
        avgBySlot[slot] = list.length > 0 ? sum / list.length : 0;
      }
      for (let d = 5; d >= 0; d--) remainingAvg[d] = remainingAvg[d + 1] + avgBySlot[SLOT_ORDER[d] - 1];
    }
    const projectedValue = (acc: ArrayLike<number>, depth: number): number => {
      if (!chainValue) return 0;
      const panel = ctx.base.spd + ctx.baseVec[6] + acc[6] + remainingAvg[depth];
      return chainValue(panel, panel + ctx.battleBonus);
    };

    const zeroAcc = new Float64Array(VEC);
    const zeroSub = new Float64Array(WKEYS.length);
    const initIdxs = new Int32Array(6).fill(-1);
    let beam: BeamState[] = [
      {
        idxs: initIdxs,
        acc: zeroAcc,
        subTotals: zeroSub,
        mask: 0,
        scoreSum: 0,
        value: partialValue(ctx, zeroAcc, zeroSub, 0, 0) + projectedValue(zeroAcc, 0),
      },
    ];

    let depth = 0;
    for (const slotNum of SLOT_ORDER) {
      const slot = slotNum - 1;
      const list = lists[slot];
      const next: BeamState[] = [];
      for (const state of beam) {
        for (const ri of list) {
          const acc = new Float64Array(state.acc);
          const a = ri * VEC;
          for (let k = 0; k < VEC; k++) acc[k] += pool.acc[a + k];
          const subTotals = new Float64Array(state.subTotals);
          const s = ri * WKEYS.length;
          for (let k = 0; k < WKEYS.length; k++) subTotals[k] += pool.subTotals[s + k];
          const mask = state.mask | pool.subMask[ri];
          const scoreSum = state.scoreSum + pool.score[ri];
          const idxs = new Int32Array(state.idxs);
          idxs[slot] = ri;
          const value = partialValue(ctx, acc, subTotals, mask, scoreSum) + projectedValue(acc, depth + 1);
          next.push({ idxs, acc, subTotals, mask, scoreSum, value });
        }
      }
      next.sort((a, b) => b.value - a.value);
      beam = next.slice(0, W);
      depth++;
    }

    // 葉節點：用完整評估（含動態套裝加成）挑最佳
    let best: BuildEval | null = null;
    let bestValue = -Infinity;
    for (const state of beam) {
      if (state.idxs.some((v) => v < 0)) continue;
      const ev = evalRunes(ctx, state.idxs);
      const value =
        -LOSS_W_SEARCH * ev.loss +
        ev.soft +
        (chainValue ? chainValue(ev.stats.spd, ev.stats.spd + ctx.battleBonus) : 0);
      if (value > bestValue) {
        bestValue = value;
        best = ev;
      }
    }
    return best;
  }

  // ── 1. 單獨測試：每隻用自己的完整符文池能不能做到 ──
  const allFree = new Int32Array(pool.size).fill(-1);
  const layoutKey = (p: number[]) => p.join(",");
  for (const ctx of contexts) {
    const layouts = layoutCandidates(pool, ctx.wish, ctx.allowedMains);
    if (layouts.length === 0) {
      ctx.layoutError =
        "找不到同時符合套裝與 2/4/6 主屬性需求的符文；請確認所選套裝／主屬性在符文池中有符文，或放寬其中一項。";
      continue;
    }
    const first = layouts[0].slotSet;
    // 目前 RTA 配裝的套裝位置排法（若符合條件）也列為候選：條件很緊時可避免被「寬鬆但品質差」的排法誤判做不到
    let currentPattern: number[] | null = null;
    let seedIdx: number[] | null = null;
    const curIds = account.rta?.loadouts?.[ctx.unitId]?.runes ?? [];
    if (curIds.length === 6) {
      const p = [0, 0, 0, 0, 0, 0, 0];
      const idxBySlot: number[] = new Array(7).fill(-1);
      let ok = true;
      for (const id of curIds) {
        const ri = idToIdx.get(id);
        if (ri == null) {
          ok = false;
          break;
        }
        const s = pool.slot[ri];
        if (idxBySlot[s] !== -1) {
          ok = false;
          break;
        }
        const asked = ctx.allowedMains[s];
        if (asked && !asked.has(pool.mainT[ri])) {
          ok = false;
          break;
        }
        idxBySlot[s] = ri;
        p[s] = pool.set[ri];
      }
      if (
        ok &&
        idxBySlot.slice(1).every((v) => v >= 0) &&
        layouts.some((l) => layoutKey(l.slotSet) === layoutKey(p))
      ) {
        currentPattern = p;
        seedIdx = idxBySlot.slice(1);
      }
    }
    // 目前配裝本身就符合條件時：沿用目前的套裝位置排法，並以目前配裝當保底解
    if (currentPattern && seedIdx) {
      setupLayout(ctx, currentPattern);
      const seed = evalRunes(ctx, seedIdx);
      if (seed.loss <= EPS) {
        ctx.standaloneBuild = seed;
        ctx.standaloneOk = true;
        ctx.indepSoft = Math.max(1e-9, seed.soft);
        ctx.seedIdx = seedIdx;
        ctx.seedBuild = seed;
        // 同一個排法下再找有沒有加權分數更高的零違反配法（找不到就沿用目前配裝）
        const ideal = searchBuild(ctx, allFree, "full");
        if (ideal && ideal.loss <= EPS && ideal.soft > seed.soft) {
          ctx.standaloneBuild = ideal;
          ctx.indepSoft = Math.max(1e-9, ideal.soft);
        }
        continue;
      }
    }
    const queue: number[][] = [first];
    if (currentPattern && layoutKey(currentPattern) !== layoutKey(first)) queue.push(currentPattern);
    for (const extra of layouts) {
      if (queue.length >= 4) break;
      const key = layoutKey(extra.slotSet);
      if (!queue.some((p) => layoutKey(p) === key)) queue.push(extra.slotSet);
    }
    let chosenPattern = first;
    let chosenBuild: BuildEval | null = null;
    let chosenLoss = Infinity;
    const considerBuild = (build: BuildEval, pattern: number[]) => {
      const better =
        !chosenBuild ||
        build.loss < chosenLoss - EPS ||
        (Math.abs(build.loss - chosenLoss) <= EPS && build.soft > chosenBuild.soft);
      if (better) {
        chosenBuild = build;
        chosenLoss = build.loss;
        chosenPattern = pattern;
      }
    };
    for (let attempt = 0; attempt < queue.length; attempt++) {
      const pattern = queue[attempt];
      setupLayout(ctx, pattern);
      // 目前配裝本身若符合這個排法與條件，先當成一個可行解（保底）
      if (currentPattern && seedIdx && layoutKey(pattern) === layoutKey(currentPattern)) {
        const seed = evalRunes(ctx, seedIdx);
        if (seed.loss <= EPS) considerBuild(seed, pattern);
      }
      if (chosenBuild && chosenLoss <= EPS) break;
      const build = searchBuild(ctx, allFree, attempt === 0 ? "full" : "fast");
      if (build) considerBuild(build, pattern);
      if (chosenBuild && chosenLoss <= EPS) break;
    }
    const picked = chosenBuild as BuildEval | null;
    if (!picked) {
      ctx.layoutError = "找不到可用符文；請確認所選套裝與主屬性。";
      continue;
    }
    setupLayout(ctx, chosenPattern);
    const finalBuild = evalRunes(ctx, picked.runeIdxs);
    ctx.standaloneBuild = finalBuild;
    if (finalBuild.loss <= EPS) {
      ctx.standaloneOk = true;
      ctx.indepSoft = Math.max(1e-9, finalBuild.soft);
    } else {
      ctx.standaloneOk = false;
    }
    if (currentPattern && seedIdx && layoutKey(chosenPattern) === layoutKey(currentPattern)) {
      const seed = evalRunes(ctx, seedIdx);
      if (seed.loss <= EPS) {
        ctx.seedIdx = seedIdx;
        ctx.seedBuild = seed;
      }
    }
  }

  // ── 2. 聯合分配：可行的先配（候選越少的越優先）──
  const feasible = contexts.filter((c) => c.standaloneOk).sort((a, b) => a.scarcity - b.scarcity || a.order - b.order);
  const idxOfCtx = new Map<UnitCtx, number>();
  contexts.forEach((c, i) => idxOfCtx.set(c, i));
  const holder = new Int32Array(pool.size).fill(-1); // 符文索引 → contexts 索引（只有可行單位參與）
  const current: (BuildEval | null)[] = contexts.map(() => null);
  const objValue = (ctx: UnitCtx, ev: BuildEval): number => -LOSS_W_OBJ * ev.loss + ev.soft / Math.max(1e-9, ctx.indepSoft);

  // ── 速度鏈（戰鬥速度，由快到慢的順序；相鄰差距 gapMin–gapMax；最後一隻面板速度下限）──
  const ctxByUnitId = new Map<number, number>();
  contexts.forEach((ctx, i) => ctxByUnitId.set(ctx.unitId, i));
  const chainAll: number[] = [];
  for (const id of chainOpt?.order ?? []) {
    const ci = ctxByUnitId.get(id);
    if (ci != null && !chainAll.includes(ci)) chainAll.push(ci);
  }
  const chainEnabled = !!chainOpt && chainAll.length > 0;
  const chainGapMin = chainEnabled ? Math.max(0, Math.round(chainOpt?.gapMin ?? 0)) : 0;
  const chainGapMax = chainEnabled ? Math.max(chainGapMin, Math.round(chainOpt?.gapMax ?? 2)) : 2;
  const chainLastPanelMin = chainEnabled ? Math.max(0, Math.round(chainOpt?.lastPanelMin ?? 0)) : 0;
  const chainAnchorApplies = chainEnabled && chainLastPanelMin > 0;
  const chainPosOf = new Map<number, number>();
  chainAll.forEach((ci, pos) => chainPosOf.set(ci, pos));
  if (chainEnabled) {
    const missingCount = feasible.filter((ctx) => !chainPosOf.has(idxOfCtx.get(ctx) as number)).length;
    if (missingCount > 0) {
      warnings.push(`有 ${missingCount} 隻已設定魔靈不在速度鏈中，這次不套用速度鏈條件。`);
    }
  }
  /** 這隻在速度鏈上的面板速度下限（最後一隻下限＋個別下限取大；0 = 不限） */
  const panelMinOf = (ci: number): number => {
    let min = contexts[ci].panelSpeedMin;
    if (chainAnchorApplies && chainPosOf.get(ci) === chainAll.length - 1) {
      min = Math.max(min, chainLastPanelMin);
    }
    return min;
  };
  /** 這隻在速度鏈上的面板速度上限（0 = 不限） */
  const panelMaxOf = (ci: number): number => contexts[ci].panelSpeedMax;
  /** 面板速度限制違反的點數（低於下限或高於上限幾速） */
  const panelBoundViolation = (ci: number, panel: number): number => {
    let points = 0;
    const min = panelMinOf(ci);
    if (min > 0 && panel < min) points += min - panel;
    const max = panelMaxOf(ci);
    if (max > 0 && panel > max) points += panel - max;
    return points;
  };
  const gapViolation = (diff: number): number =>
    diff < chainGapMin ? chainGapMin - diff : diff > chainGapMax ? diff - chainGapMax : 0;
  const battleOf = (ci: number, ev: BuildEval | null | undefined): number | null =>
    ev ? ev.stats.spd + contexts[ci].battleBonus : null;
  /** 目前（可覆寫指定幾隻）整條速度鏈的違反點數：相鄰差距超出 + 每隻的面板速度下限／上限 */
  const chainViolationPoints = (overrides?: Map<number, BuildEval | null>): number => {
    if (!chainEnabled) return 0;
    const evAt = (ci: number): BuildEval | null => {
      if (overrides && overrides.has(ci)) return overrides.get(ci) ?? null;
      return current[ci];
    };
    const speedAt = (ci: number): number | null => battleOf(ci, evAt(ci));
    let points = 0;
    for (let pos = 0; pos + 1 < chainAll.length; pos++) {
      const a = speedAt(chainAll[pos]);
      const b = speedAt(chainAll[pos + 1]);
      if (a != null && b != null) points += gapViolation(a - b);
    }
    for (const ci of chainAll) {
      const ev = evAt(ci);
      if (ev) points += panelBoundViolation(ci, ev.stats.spd);
    }
    return points;
  };
  /** 速度鏈在 objective 裡的損失（1 點速度 = 0.01 loss，和 1% 面板下限缺口同權） */
  const chainPenalty = (overrides?: Map<number, BuildEval | null>): number => chainViolationPoints(overrides) / 100;

  // 速度鏈目標速度：用「由快到慢每級差 1 速（若規則允許）」排出整齊的目標，
  // 目標最後一隻至少要達到錨定下限，且每隻目標不能低於牠們自然能配到的最低速度。
  const chainTargetGap = chainEnabled
    ? Math.min(chainGapMax, Math.max(chainGapMin, chainGapMax >= 1 ? 1 : 0))
    : 0;
  const chainTargetPanelSpeed: number[] = new Array<number>(contexts.length).fill(0);
  if (chainEnabled) {
    // 由慢到快排目標：每隻先抓自然可達最低／配裝條件／個別下限，再讓更快的一隻多目標差距；
    // 若個別上限較低，就把目標壓在上限內（差距縮到 gapMin，真的卡住才犧牲上限）。
    const tBattle = new Array<number>(chainAll.length).fill(0);
    for (let pos = chainAll.length - 1; pos >= 0; pos--) {
      const ci = chainAll[pos];
      const ctx = contexts[ci];
      let minFlat = 0;
      let naturalOk = true;
      for (let slot = 1; slot <= 6; slot++) {
        const list = ctx.sorted[slot];
        if (!list || list.length === 0) {
          naturalOk = false;
          break;
        }
        let minv = Infinity;
        for (const ri of list) {
          const sp = pool.acc[ri * VEC + 6];
          if (sp < minv) minv = sp;
        }
        if (minv !== Infinity) minFlat += minv;
      }
      const naturalMinBattle = naturalOk
        ? ctx.base.spd + ctx.baseVec[6] + minFlat + ctx.battleBonus
        : ctx.base.spd + ctx.battleBonus;
      const condMinBattle = ctx.mins[0] > 0 ? ctx.mins[0] + ctx.battleBonus : 0;
      const minP = panelMinOf(ci);
      const maxP = panelMaxOf(ci);
      const boundMinBattle = minP > 0 ? minP + ctx.battleBonus : 0;
      const lower = Math.max(naturalMinBattle, condMinBattle, boundMinBattle, 0);
      const upper = maxP > 0 ? maxP + ctx.battleBonus : Infinity;
      if (pos === chainAll.length - 1) {
        tBattle[pos] = lower;
      } else {
        const next = tBattle[pos + 1];
        const lo = Math.max(lower, next + chainGapMin);
        const hi = upper === Infinity ? Infinity : Math.max(lo, upper);
        tBattle[pos] = Math.min(hi, Math.max(lo, next + chainTargetGap));
      }
      let targetPanel = Math.round(tBattle[pos] - ctx.battleBonus);
      if (minP > 0) targetPanel = Math.max(minP, targetPanel);
      // 上限真的和差距需求衝突時，目標先維持合法差距，讓罰則去取捨
      if (maxP > 0 && tBattle[pos] <= upper + 1e-9) targetPanel = Math.min(maxP, targetPanel);
      chainTargetPanelSpeed[ci] = Math.max(0, targetPanel);
    }
  }
  const chainTargetDeviation = (overrides?: Map<number, BuildEval | null>): number => {
    if (!chainEnabled) return 0;
    let dev = 0;
    for (const ci of chainAll) {
      const target = chainTargetPanelSpeed[ci];
      if (!(target > 0)) continue;
      const ev = overrides && overrides.has(ci) ? overrides.get(ci) ?? null : current[ci];
      if (ev) dev += Math.abs(ev.stats.spd - target);
    }
    return dev;
  };
  let chainTargetWeight = 1;
  /** 速度鏈總損失＝實際相鄰差距違反 + 偏離目標速度（第一階段用目標引導；第二階段只看實際差距） */
  const chainObjectiveLoss = (overrides?: Map<number, BuildEval | null>): number =>
    chainPenalty(overrides) + (chainTargetWeight * chainTargetDeviation(overrides)) / 100;

  /**
   * 由慢到快逐一對齊：先讓最後一隻達到下限（或維持目前速度），再往前每一隻都對齊「下一隻目前戰鬥速度 + gapMin」。
   * 這樣只靠單隻移動修不好的「同速鏈」可以整段往後推移，不會兩邊差距互相抵銷而卡住。
   */
  const alignChainBackward = (): boolean => {
    let anyChanged = false;
    chainTargetWeight = 1;
    for (let pos = chainAll.length - 1; pos >= 0; pos--) {
      if (Date.now() > deadline) break;
      const ci = chainAll[pos];
      const ctx = contexts[ci];
      if (!ctx.standaloneOk || !current[ci]) continue;
      const bonus = ctx.battleBonus;
      const minP = panelMinOf(ci);
      const maxP = panelMaxOf(ci);
      const minBattle = minP > 0 ? minP + bonus : 0;
      const maxBattle = maxP > 0 ? maxP + bonus : Infinity;
      let targetBattle: number | null = null;
      let nextMinBattle = 0;
      if (pos === chainAll.length - 1) {
        // 最後一隻：目前速度已在限制內就維持；低於下限拉到下限、高於上限壓到上限
        const curBattle = battleOf(ci, current[ci]) ?? 0;
        let t = curBattle;
        if (minBattle > 0 && t < minBattle) t = minBattle;
        if (maxBattle !== Infinity && t > maxBattle) t = maxBattle;
        if (minBattle > maxBattle) t = minBattle;
        targetBattle = t;
      } else {
        const nextBattle = battleOf(chainAll[pos + 1], current[chainAll[pos + 1]]);
        if (nextBattle == null) continue;
        nextMinBattle = nextBattle + chainGapMin;
        let t = nextMinBattle;
        if (minBattle > t) t = minBattle;
        if (maxBattle !== Infinity && t > maxBattle && maxBattle >= nextMinBattle) t = maxBattle;
        targetBattle = t;
      }
      if (targetBattle == null) continue;
      let targetPanel = Math.max(0, Math.round(targetBattle - bonus));
      if (minP > 0) targetPanel = Math.max(minP, targetPanel);
      const upperCompatible =
        maxP > 0 && (pos === chainAll.length - 1 || maxBattle >= nextMinBattle);
      if (upperCompatible) targetPanel = Math.min(panelMaxOf(ci), targetPanel);
      chainTargetPanelSpeed[ci] = targetPanel;
      if (rebuildUnit(ci)) anyChanged = true;
    }
    return anyChanged;
  };

  /** 給 searchBuild 的速度鏈引導：相對於目前這隻的舊配裝，新配裝在速度鏈上改善多少 */
  const makeChainValueFor = (ci: number): ((panelSpd: number, battleSpd: number) => number) | undefined => {
    if (!chainEnabled) return undefined;
    const pos = chainPosOf.get(ci);
    if (pos == null) return undefined;
    const curEv = current[ci];
    const curBattle = battleOf(ci, curEv);
    const curPanel = curEv ? curEv.stats.spd : null;
    const targetPanel = chainTargetPanelSpeed[ci] || 0;
    const prevBattle = pos > 0 ? battleOf(chainAll[pos - 1], current[chainAll[pos - 1]]) : null;
    const nextBattle = pos + 1 < chainAll.length ? battleOf(chainAll[pos + 1], current[chainAll[pos + 1]]) : null;
    let before = 0;
    if (prevBattle != null && curBattle != null) before += gapViolation(prevBattle - curBattle);
    if (nextBattle != null && curBattle != null) before += gapViolation(curBattle - nextBattle);
    if (curPanel != null) before += panelBoundViolation(ci, curPanel);
    if (targetPanel > 0 && curPanel != null) before += chainTargetWeight * Math.abs(curPanel - targetPanel);
    const scale = LOSS_W_OBJ * Math.max(1e-9, contexts[ci].indepSoft);
    return (panelSpd: number, battleSpd: number) => {
      let after = 0;
      if (prevBattle != null) after += gapViolation(prevBattle - battleSpd);
      if (nextBattle != null) after += gapViolation(battleSpd - nextBattle);
      after += panelBoundViolation(ci, panelSpd);
      if (targetPanel > 0) after += chainTargetWeight * Math.abs(panelSpd - targetPanel);
      return -scale * ((after - before) / 100);
    };
  };
  /** 同一隻兩個候選的總分（含速度鏈） */
  const scoreWithChain = (ci: number, ev: BuildEval): number =>
    objValue(contexts[ci], ev) - LOSS_W_OBJ * chainObjectiveLoss(new Map([[ci, ev]]));

  const assignRunes = (ci: number, ev: BuildEval) => {
    for (const ri of ev.runeIdxs) holder[ri] = ci;
  };
  const releaseRunes = (ci: number) => {
    const ev = current[ci];
    if (!ev) return;
    for (const ri of ev.runeIdxs) if (holder[ri] === ci) holder[ri] = -1;
  };

  // 先沿用「目前 RTA 配裝本身就符合條件」的保底解（不搶別隻的符文時），再替其他魔靈搜尋
  const assignedSeed = new Set<number>();
  for (const ctx of feasible) {
    if (!ctx.seedIdx || !ctx.seedBuild) continue;
    if (!ctx.seedIdx.every((ri) => holder[ri] === -1)) continue;
    const ci = idxOfCtx.get(ctx) as number;
    const seed = evalRunes(ctx, ctx.seedIdx);
    if (seed.loss > EPS) continue;
    current[ci] = seed;
    assignRunes(ci, seed);
    assignedSeed.add(ci);
  }
  for (const ctx of feasible) {
    const ci = idxOfCtx.get(ctx) as number;
    if (assignedSeed.has(ci)) continue;
    const chainValue = makeChainValueFor(ci);
    let build = searchBuild(ctx, holder, "fast", chainValue ? { chainValue } : undefined);
    if (ctx.seedIdx && ctx.seedIdx.every((ri) => holder[ri] === -1)) {
      const seed = evalRunes(ctx, ctx.seedIdx);
      if (!build || scoreWithChain(ci, seed) > scoreWithChain(ci, build)) build = seed;
    }
    if (build) {
      current[ci] = build;
      assignRunes(ci, build);
    }
  }

  // ── 3. 聯合改良 ──
  const runeFitsSlot = (ctx: UnitCtx, ri: number, slot: number): boolean => {
    const reqSet = ctx.slotSet[slot];
    if (reqSet > 0 && pool.set[ri] !== reqSet) return false;
    const mains = ctx.allowedMains[slot];
    if (mains && !mains.has(pool.mainT[ri])) return false;
    return true;
  };
  const timeBudget = chainEnabled ? (contexts.length > 40 ? 9000 : 6000) : contexts.length > 40 ? 6000 : 3500;
  const deadline = t0 + timeBudget;

  /** 放掉單位的符文重新搜尋，變好就採用。 */
  const rebuildUnit = (ci: number): boolean => {
    const ctx = contexts[ci];
    const cur = current[ci];
    releaseRunes(ci);
    const chainValue = makeChainValueFor(ci);
    let cand = searchBuild(ctx, holder, "fast", chainValue ? { chainValue } : undefined);
    if (ctx.seedIdx && ctx.seedIdx.every((ri) => holder[ri] === -1)) {
      const seed = evalRunes(ctx, ctx.seedIdx);
      if (!cand || scoreWithChain(ci, seed) > scoreWithChain(ci, cand)) cand = seed;
    }
    if (cand) {
      if (!cur) {
        current[ci] = cand;
        assignRunes(ci, cand);
        return true;
      }
      const beforeChain = chainObjectiveLoss();
      const afterChain = chainObjectiveLoss(new Map([[ci, cand]]));
      const delta = objValue(ctx, cand) - objValue(ctx, cur) - LOSS_W_OBJ * (afterChain - beforeChain);
      if (delta > EPS) {
        current[ci] = cand;
        assignRunes(ci, cand);
        return true;
      }
    }
    if (cur) assignRunes(ci, cur);
    return false;
  };

  /** 所有可行单位的單顆替換／互換掃描一輪。 */
  const sweepSlots = (): boolean => {
    let changed = false;
    for (const ctx of feasible) {
      if (Date.now() > deadline) break;
      const ci = idxOfCtx.get(ctx) as number;
      for (let slot = 1; slot <= 6; slot++) {
        const cur = current[ci];
        if (!cur) continue;
        const r1 = cur.runeIdxs[slot - 1];
        let best: { delta: number; type: "replace" | "swap"; r2: number; h: number; newU: BuildEval; newH?: BuildEval } | null = null;
        const curObj = objValue(ctx, cur);
        const baseChain = chainObjectiveLoss();
        for (const r2 of ctx.scan[slot]) {
          if (r2 === r1) continue;
          const h = holder[r2];
          if (h === -1) {
            const idxs = cur.runeIdxs.slice();
            idxs[slot - 1] = r2;
            const ev = evalRunes(ctx, idxs);
            const delta =
              objValue(ctx, ev) - curObj - LOSS_W_OBJ * (chainObjectiveLoss(new Map([[ci, ev]])) - baseChain);
            if (delta > EPS && delta > (best?.delta ?? 0)) best = { delta, type: "replace", r2, h, newU: ev };
          } else if (h !== ci) {
            const ctxH = contexts[h];
            const curH = current[h];
            if (!curH || !ctxH) continue;
            if (!runeFitsSlot(ctxH, r1, slot)) continue;
            const remaining = holder[r1];
            if (remaining !== ci && remaining !== -1) continue;
            const idxsU = cur.runeIdxs.slice();
            idxsU[slot - 1] = r2;
            const idxsH = curH.runeIdxs.slice();
            idxsH[slot - 1] = r1;
            const evU = evalRunes(ctx, idxsU);
            const evH = evalRunes(ctxH, idxsH);
            const chainDelta = chainObjectiveLoss(new Map<number, BuildEval | null>([[ci, evU], [h, evH]])) - baseChain;
            const delta =
              objValue(ctx, evU) - curObj + objValue(ctxH, evH) - objValue(ctxH, curH) - LOSS_W_OBJ * chainDelta;
            if (delta > EPS && delta > (best?.delta ?? 0)) best = { delta, type: "swap", r2, h, newU: evU, newH: evH };
          }
        }
        if (best) {
          if (best.type === "replace") {
            holder[r1] = -1;
            holder[best.r2] = ci;
            current[ci] = best.newU;
          } else {
            holder[r1] = best.h;
            holder[best.r2] = ci;
            current[ci] = best.newU;
            current[best.h] = best.newH as BuildEval;
          }
          changed = true;
        }
      }
    }
    return changed;
  };

  // 先全身重建一次，再做替換／互換直到穩定，最後再重建一次
  if (chainEnabled) {
    // 第一階段：用「由快到慢每級差 1 速」的目標速度引導全部魔靈對齊
    for (let round = 0; round < 10 && Date.now() < deadline; round++) {
      let changed = false;
      for (const ctx of feasible) {
        if (Date.now() > deadline) break;
        if (rebuildUnit(idxOfCtx.get(ctx) as number)) changed = true;
      }
      if (Date.now() > deadline) break;
      if (sweepSlots()) changed = true;
      if (!changed) break;
    }
    // 第二階段：由慢到快重新對齊整條鏈（處理單隻移動修不好的整段同速／差 1 卡住）
    for (let round = 0; round < 4 && Date.now() < deadline; round++) {
      const changed = alignChainBackward();
      if (Date.now() < deadline) sweepSlots();
      if (chainViolationPoints() === 0 || !changed) break;
    }
    // 第三階段：拿掉目標偏差的引導，只修正實際相鄰差距違反與最後一隻下限
    if (chainViolationPoints() > 0 && Date.now() < deadline) {
      chainTargetWeight = 0;
      for (let round = 0; round < 8 && Date.now() < deadline; round++) {
        const affected = new Set<number>();
        for (let pos = 0; pos + 1 < chainAll.length; pos++) {
          const a = battleOf(chainAll[pos], current[chainAll[pos]]);
          const b = battleOf(chainAll[pos + 1], current[chainAll[pos + 1]]);
          if (a != null && b != null && gapViolation(a - b) > 0) {
            affected.add(chainAll[pos]);
            affected.add(chainAll[pos + 1]);
          }
        }
        for (const ci of chainAll) {
          const ev = current[ci];
          if (ev && panelBoundViolation(ci, ev.stats.spd) > 0) affected.add(ci);
        }
        let changed = false;
        for (const ci of affected) {
          if (Date.now() > deadline) break;
          if (rebuildUnit(ci)) changed = true;
        }
        if (Date.now() > deadline) break;
        if (sweepSlots()) changed = true;
        if (chainViolationPoints() === 0) break;
        if (!changed) break;
      }
    }
  } else {
    for (const ctx of feasible) {
      if (Date.now() > deadline) break;
      rebuildUnit(idxOfCtx.get(ctx) as number);
    }
    for (let round = 0; round < 8 && Date.now() < deadline; round++) {
      if (!sweepSlots()) break;
    }
    for (const ctx of feasible) {
      if (Date.now() > deadline) break;
      rebuildUnit(idxOfCtx.get(ctx) as number);
    }
  }
  if (Date.now() > deadline) warnings.push("計算時間已達上限，結果為目前為止的最佳配法。");

  // ── 4. 整理結果 ──
  const runeIdsOf = (build: BuildEval): number[] => build.runeIdxs.map((ri) => pool.runes[ri].id);
  const units: RtaWishUnitResult[] = contexts.map((ctx) => {
    const ci = idxOfCtx.get(ctx) as number;
    const baseInfo = { unitId: ctx.unitId, master: ctx.master, name: ctx.name };
    if (ctx.layoutError) {
      return {
        ...baseInfo,
        status: "impossible" as const,
        standaloneOk: false,
        runeIds: [],
        stats: null,
        misses: [{ type: "layout" as const, detail: ctx.layoutError }],
        softScore: 0,
        relativeScore: 0,
      };
    }
    if (!ctx.standaloneOk) {
      const build = ctx.standaloneBuild;
      if (!build) {
        return {
          ...baseInfo,
          status: "impossible" as const,
          standaloneOk: false,
          runeIds: [],
          stats: null,
          misses: [{ type: "layout" as const, detail: "找不到可用符文。" }],
          softScore: 0,
          relativeScore: 0,
        };
      }
      const misses: RtaWishMiss[] = [
        ...build.shortfalls.map((sf) => ({ type: "min" as const, key: sf.key, required: sf.required, actual: sf.actual })),
        ...build.missingSubs.map((k) => ({ type: "sub" as const, key: WKEYS[k] })),
      ];
      return {
        ...baseInfo,
        status: "impossible" as const,
        standaloneOk: false,
        runeIds: runeIdsOf(build),
        stats: build.stats,
        misses,
        softScore: build.soft,
        relativeScore: 0,
      };
    }
    const build = current[ci];
    if (!build) {
      return {
        ...baseInfo,
        status: "impossible" as const,
        standaloneOk: true,
        runeIds: [],
        stats: null,
        misses: [{ type: "layout" as const, detail: "這個位置／套裝的符文已被其他魔靈用完，找不到可用符文。" }],
        softScore: 0,
        relativeScore: 0,
      };
    }
    const misses: RtaWishMiss[] = [
      ...build.shortfalls.map((sf) => ({ type: "min" as const, key: sf.key, required: sf.required, actual: sf.actual })),
      ...build.missingSubs.map((k) => ({ type: "sub" as const, key: WKEYS[k] })),
    ];
    return {
      ...baseInfo,
      status: misses.length === 0 ? "ok" : "partial",
      standaloneOk: true,
      runeIds: runeIdsOf(build),
      stats: build.stats,
      misses,
      softScore: build.soft,
      relativeScore: Math.max(0, Math.min(1, build.soft / Math.max(1e-9, ctx.indepSoft))),
    };
  });

  // ── 速度鏈最終驗證（戰鬥速度順序、相鄰差距、最後一隻面板下限）──
  let speedChainResult: RtaWishSpeedChainResult | undefined;
  if (chainEnabled) {
    const chainMisses: string[] = [];
    const unitChainMisses = new Map<number, string[]>();
    const addUnitChainMiss = (ci: number, text: string) => {
      const arr = unitChainMisses.get(ci) ?? [];
      if (!arr.includes(text)) arr.push(text);
      unitChainMisses.set(ci, arr);
    };
    const rows: RtaWishSpeedChainRow[] = chainAll.map((ci, pos) => {
      const ctx = contexts[ci];
      const res = units[ci];
      const panelSpd = res.stats ? res.stats.spd : null;
      const battleSpd = panelSpd != null ? panelSpd + ctx.battleBonus : null;
      const panelMin = panelMinOf(ci);
      const panelMax = panelMaxOf(ci);
      const speedOk =
        panelSpd != null &&
        (panelMin === 0 || panelSpd >= panelMin) &&
        (panelMax === 0 || panelSpd <= panelMax);
      if (battleSpd == null) {
        chainMisses.push(`第 ${pos + 1} 隻「${ctx.name}」沒有可用配法，無法計算戰鬥速度。`);
      }
      return {
        unitId: ctx.unitId,
        name: ctx.name,
        battleSpd,
        panelSpd,
        bonus: ctx.battleBonus,
        gapToNext: null,
        gapOk: true,
        panelMin,
        panelMax,
        speedOk,
      };
    });
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (i + 1 < rows.length) {
        const next = rows[i + 1];
        if (row.battleSpd != null && next.battleSpd != null) {
          const diff = row.battleSpd - next.battleSpd;
          row.gapToNext = diff;
          row.gapOk = diff >= chainGapMin && diff <= chainGapMax;
          if (!row.gapOk) {
            const rangeText = `${chainGapMin}–${chainGapMax}`;
            chainMisses.push(
              `第 ${i + 1} 隻「${row.name}」與第 ${i + 2} 隻「${next.name}」戰鬥速度差 ${diff}（要求 ${rangeText}）`,
            );
            addUnitChainMiss(
              chainAll[i],
              `與第 ${i + 2} 隻「${next.name}」戰鬥速度差 ${diff}（要求 ${rangeText}）`,
            );
            addUnitChainMiss(
              chainAll[i + 1],
              `與第 ${i + 1} 隻「${row.name}」戰鬥速度差 ${diff}（要求 ${rangeText}）`,
            );
          }
        } else {
          row.gapOk = false;
        }
      }
    }
    const lastPos = rows.length - 1;
    const lastBonus = contexts[chainAll[lastPos]].battleBonus;
    const lastBattleMin = chainLastPanelMin > 0 ? chainLastPanelMin + lastBonus : 0;
    if (chainLastPanelMin > 0) {
      const lastRow = rows[lastPos];
      if (lastRow.panelSpd != null && lastRow.panelSpd < chainLastPanelMin) {
        const msg = `最後一隻面板速度 ${lastRow.panelSpd} 低於下限 ${chainLastPanelMin}（戰鬥速度 ${lastRow.battleSpd} 低於 ${lastBattleMin}）`;
        chainMisses.push(`第 ${lastPos + 1} 隻「${lastRow.name}」${msg}`);
        addUnitChainMiss(chainAll[lastPos], msg);
      }
    }
    // 速度鏈中特定魔靈的面板速度下限／上限
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const ci = chainAll[i];
      const ctx = contexts[ci];
      if (row.panelSpd == null) continue;
      if (ctx.panelSpeedMin > 0 && row.panelSpd < ctx.panelSpeedMin) {
        const msg = `面板速度 ${row.panelSpd} 低於指定下限 ${ctx.panelSpeedMin}`;
        chainMisses.push(`第 ${i + 1} 隻「${row.name}」${msg}`);
        addUnitChainMiss(ci, msg);
      }
      if (ctx.panelSpeedMax > 0 && row.panelSpd > ctx.panelSpeedMax) {
        const msg = `面板速度 ${row.panelSpd} 高於指定上限 ${ctx.panelSpeedMax}`;
        chainMisses.push(`第 ${i + 1} 隻「${row.name}」${msg}`);
        addUnitChainMiss(ci, msg);
      }
    }
    for (const [ci, details] of unitChainMisses) {
      const res = units[ci];
      for (const detail of details) res.misses.push({ type: "chain", detail });
      if (res.status === "ok") res.status = "partial";
    }
    speedChainResult = {
      enabled: true,
      ok: chainMisses.length === 0 && rows.every((r) => r.battleSpd != null),
      gapMin: chainGapMin,
      gapMax: chainGapMax,
      lastPanelMin: chainLastPanelMin,
      lastBattleMin,
      misses: chainMisses,
      rows,
    };
  }

  const okCount = units.filter((u) => u.status === "ok").length;
  const partialCount = units.filter((u) => u.status === "partial").length;
  const impossibleCount = units.filter((u) => u.status === "impossible").length;
  return {
    units,
    configuredCount: units.length,
    okCount,
    partialCount,
    impossibleCount,
    allOk: units.length > 0 && okCount === units.length,
    poolSize: pool.size,
    elapsedMs: Date.now() - t0,
    warnings,
    ...(speedChainResult ? { speedChain: speedChainResult } : {}),
  };
}

/** 把結果轉成指定單位的 status（找不到時 undefined），方便 UI 顯示在池子卡片上。 */
export function rtaWishStatusOf(result: RtaWishPlanResult | null, unitId: number): RtaWishStatus | undefined {
  return result?.units.find((u) => u.unitId === unitId)?.status;
}

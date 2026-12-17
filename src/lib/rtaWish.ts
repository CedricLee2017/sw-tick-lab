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
export type RtaWishMiss = RtaWishMissMin | RtaWishMissSub | RtaWishMissLayout;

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
}

const clampInt = (value: unknown, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
};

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
 */
export function planRtaWishes(
  account: Account,
  monsters: ReadonlyMap<number, Monster>,
  unitIds: number[],
  wishes: Record<number, RtaUnitWish>,
): RtaWishPlanResult {
  const t0 = Date.now();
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
      const addExtras = (arr: number[] | undefined) => {
        if (!arr) return;
        let added = 0;
        for (const ri of arr) {
          if (seen.has(ri)) continue;
          seen.add(ri);
          scan.push(ri);
          added++;
          if (added >= E_SCAN) break;
        }
      };
      for (const k of ctx.minKeys) addExtras(ctx.statCands[slot]?.[k]);
      for (const k of ctx.mustSubs) addExtras(ctx.subCands[slot]?.[k]);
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
        const addExtra = (arr: number[] | undefined | null) => {
          if (!arr) return;
          let added = 0;
          for (const ri of arr) {
            if (holder[ri] !== -1 || seen.has(ri)) continue;
            seen.add(ri);
            out.push(ri);
            added++;
            if (added >= E) break;
          }
        };
        for (const k of ctx.minKeys) addExtra(ctx.statCands[slot]?.[k]);
        for (const k of ctx.mustSubs) addExtra(ctx.subCands[slot]?.[k]);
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
  ): BuildEval | null {
    const K = quality === "full" ? 32 : 22;
    const E = quality === "full" ? 5 : 3;
    const W = quality === "full" ? 56 : 30;
    const { lists } = trimCandidates(ctx, holder, K, E);
    for (let i = 0; i < 6; i++) if (lists[i].length === 0) return null;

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
        value: partialValue(ctx, zeroAcc, zeroSub, 0, 0),
      },
    ];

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
          const value = partialValue(ctx, acc, subTotals, mask, scoreSum);
          next.push({ idxs, acc, subTotals, mask, scoreSum, value });
        }
      }
      next.sort((a, b) => b.value - a.value);
      beam = next.slice(0, W);
    }

    // 葉節點：用完整評估（含動態套裝加成）挑最佳
    let best: BuildEval | null = null;
    let bestValue = -Infinity;
    for (const state of beam) {
      if (state.idxs.some((v) => v < 0)) continue;
      const ev = evalRunes(ctx, state.idxs);
      const value = -LOSS_W_SEARCH * ev.loss + ev.soft;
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
    let build = searchBuild(ctx, holder, "fast");
    if (ctx.seedIdx && ctx.seedIdx.every((ri) => holder[ri] === -1)) {
      const seed = evalRunes(ctx, ctx.seedIdx);
      if (!build || objValue(ctx, seed) > objValue(ctx, build)) build = seed;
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
  const timeBudget = contexts.length > 40 ? 6000 : 3500;
  const deadline = t0 + timeBudget;

  /** 放掉單位的符文重新搜尋，變好就採用。 */
  const rebuildUnit = (ci: number): boolean => {
    const ctx = contexts[ci];
    const cur = current[ci];
    releaseRunes(ci);
    let cand = searchBuild(ctx, holder, "fast");
    if (ctx.seedIdx && ctx.seedIdx.every((ri) => holder[ri] === -1)) {
      const seed = evalRunes(ctx, ctx.seedIdx);
      if (!cand || objValue(ctx, seed) > objValue(ctx, cand)) cand = seed;
    }
    if (cand && (!cur || objValue(ctx, cand) > objValue(ctx, cur) + EPS)) {
      current[ci] = cand;
      assignRunes(ci, cand);
      return true;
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
        for (const r2 of ctx.scan[slot]) {
          if (r2 === r1) continue;
          const h = holder[r2];
          if (h === -1) {
            const idxs = cur.runeIdxs.slice();
            idxs[slot - 1] = r2;
            const ev = evalRunes(ctx, idxs);
            const delta = objValue(ctx, ev) - curObj;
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
            const delta = objValue(ctx, evU) - curObj + objValue(ctxH, evH) - objValue(ctxH, curH);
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
  };
}

/** 把結果轉成指定單位的 status（找不到時 undefined），方便 UI 顯示在池子卡片上。 */
export function rtaWishStatusOf(result: RtaWishPlanResult | null, unitId: number): RtaWishStatus | undefined {
  return result?.units.find((u) => u.unitId === unitId)?.status;
}

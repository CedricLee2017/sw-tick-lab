/**
 * RTA 核心 30 隻配符（暴走／絕望 4 件 + 意志 2 件）。
 *
 * 目的：從存檔的 RTA 最愛裡找出「目前配裝就是暴走/絕望 4 件 + 意志 2 件」的核心魔靈，
 * 自動沿用每隻目前的 4 件套選擇、各位置套裝（哪些位置是意志）與 2/4/6 主屬性作為模板，
 * 再從全帳號的暴走/絕望/意志符文池「同時」重新分配符文，讓 30 隻一起配好。
 *
 * 規則：
 * - 每隻的套裝、主屬性、目前速度順序（由快到慢，同速可並列）都固定，不讓角色定位跑掉。
 * - 速度、暴擊率、效果命中、效果抵抗不可低於目前；體力／攻擊／防禦／暴擊傷害預設也不可低於目前，
 *   可用 tolerance（--tol）放寬允許低於目前的最大比例。
 * - 在符合上面條件下，最大化「角色加權面板」（速度權重最高；打手才計攻擊／暴率／暴傷的額外加分）。
 *
 * 演算法：以目前 30 隻配裝為起點做局部搜尋，每步找最佳：
 *   (1) 換成未使用的符文
 *   (2) 兩隻同位置／同套裝／同主屬性互換符文
 *   (3) 搶走別隻的符文，讓原本那隻改拿這個位置最好的未使用符文（避免被兼容性卡死）
 * 每次只接受能維持樓地板與速度順序、且加權總分上升的移動，直到沒有更好的移動為止。
 */
import type { StatKey } from "./constants";
import {
  addArtifactToAccum,
  addRuneToAccum,
  baseStats,
  defaultBonus,
  emptyAccum,
  statsForRunes,
} from "./stats";
import type { Account, Artifact, Monster, Rune, Stats, Unit } from "./types";

export const RTA_CORE30_SET = { VIOLENT: 13, DESPAIR: 10, WILL: 15 } as const;
export const RTA_CORE30_LIMIT = 30;
export const RTA_CORE30_DEFAULT_TOLERANCE = 0;
export const RTA_CORE30_DEFAULT_SPEED_WEIGHT = 4;

const CORE30_SETS = new Set<number>([RTA_CORE30_SET.VIOLENT, RTA_CORE30_SET.DESPAIR, RTA_CORE30_SET.WILL]);
const STAT_KEYS: (keyof Core30Stats)[] = ["spd", "hp", "atk", "def", "cr", "cd", "acc", "res"];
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
const VEC_SIZE = ACC_FIELDS.length;

export interface Core30Stats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  cr: number;
  cd: number;
  res: number;
  acc: number;
}

export interface RtaCore30Candidate {
  unitId: number;
  unit: Unit;
  monster: Monster;
  /** 4 件套：13 暴走 或 10 絕望 */
  fourSet: number;
  /** 目前的 6 顆符文（依位置 1..6） */
  runes: Rune[];
  favoriteIndex: number;
}

export interface RtaCore30Options {
  /**
   * 體力／攻擊／防禦／暴擊傷害可低於目前的最大比例（0 = 不可低於目前，0.03 = 最多低 3%）。
   * 速度／暴擊率／命中／抵抗永遠不可低於目前。預設 0。
   */
  tolerance?: number;
  /** 速度在加權分數中的權重（每 1% 相對速度的價值），預設 4。 */
  speedWeight?: number;
  /**
   * 指定要配的魔靈（名稱，不分大小寫／去除前後空白，或 unit id）。
   * 未指定＝自動選出所有符合的候選，最多 limit 隻。
   */
  units?: (string | number)[];
  /** 自動選取時最多取幾隻，預設 30 */
  limit?: number;
}

export interface RtaCore30UnitResult {
  unitId: number;
  master: number;
  name: string;
  fourSet: number;
  twoSet: number;
  /** 2/4/6 號主屬性 type id */
  mains: { 2: number; 4: number; 6: number };
  /** 速度順序（1 = 最快） */
  speedRank: number;
  /** 新配裝（依位置 1..6）的符文 id */
  runeIds: number[];
  /** 原本 RTA 配裝（依位置 1..6）的符文 id */
  previousRuneIds: number[];
  changedSlots: number[];
  stats: Core30Stats;
  before: Core30Stats;
  /** 這隻的加權分數變化（0 = 與目前同分；正數 = 比目前好） */
  qualityGain: number;
  /** 低於目前數值的項目（依樓地板規則允許的微小差距） */
  below: { key: keyof Core30Stats; delta: number }[];
}

export interface RtaCore30Result {
  units: RtaCore30UnitResult[];
  /** 暴走/絕望/意志符文池總數 */
  poolSize: number;
  /** 符合條件的候選數（RTA 最愛中目前是暴走/絕望4+意志2） */
  candidateCount: number;
  /** 實際配了幾隻 */
  selectedCount: number;
  requestedCount: number;
  tolerance: number;
  speedWeight: number;
  /** 全部魔靈的加權分數總變化（起點為 0） */
  qualityGain: number;
  /** 有換符文的魔靈數 */
  unitsChanged: number;
  /** 換掉的符文顆數 */
  runesChanged: number;
  warnings: string[];
  elapsedMs: number;
}

/** 判斷一組符文是不是「暴走/絕望 4 件 + 意志 2 件」，是的話回傳 4 件套的 id。 */
export function core30FourSetOf(runes: Rune[]): number | null {
  if (runes.length !== 6) return null;
  let violent = 0;
  let despair = 0;
  let will = 0;
  for (const rune of runes) {
    if (rune.set === RTA_CORE30_SET.VIOLENT) violent += 1;
    else if (rune.set === RTA_CORE30_SET.DESPAIR) despair += 1;
    else if (rune.set === RTA_CORE30_SET.WILL) will += 1;
    else return null;
  }
  if (will !== 2) return null;
  if (violent === 4 && despair === 0) return RTA_CORE30_SET.VIOLENT;
  if (despair === 4 && violent === 0) return RTA_CORE30_SET.DESPAIR;
  return null;
}

/** 從 RTA 最愛與 RTA 配裝挑出核心候選（目前是暴走/絕望 4 件 + 意志 2 件）。 */
export function findRtaCore30Candidates(
  account: Account,
  monsters: ReadonlyMap<number, Monster>,
): RtaCore30Candidate[] {
  const favorites = account.rta?.favorites ?? [];
  const loadouts = account.rta?.loadouts ?? {};
  const unitMap = new Map(account.units.map((unit) => [unit.id, unit]));
  const runeMap = new Map(account.runes.map((rune) => [rune.id, rune]));
  const out: RtaCore30Candidate[] = [];
  const seen = new Set<number>();
  favorites.forEach((unitId, favoriteIndex) => {
    if (seen.has(unitId)) return;
    seen.add(unitId);
    const unit = unitMap.get(unitId);
    if (!unit) return;
    const monster = monsters.get(unit.master);
    if (!monster) return;
    const ids = loadouts[unitId]?.runes ?? [];
    if (ids.length !== 6) return;
    const runes = ids.map((id) => runeMap.get(id));
    if (runes.some((rune) => !rune)) return;
    const bySlot: Rune[] = new Array(6);
    for (const rune of runes as Rune[]) {
      if (rune.slot < 1 || rune.slot > 6 || bySlot[rune.slot - 1]) return;
      bySlot[rune.slot - 1] = rune;
    }
    if (bySlot.some((rune) => !rune)) return;
    const fourSet = core30FourSetOf(bySlot);
    if (fourSet == null) return;
    out.push({ unitId, unit, monster, fourSet, runes: bySlot, favoriteIndex });
  });
  return out;
}

/** 配裝結果的數值（與遊戲 RTA 面板一致：不含建築與隊長技，含神器固定值與精煉） */
export function core30RtaBonus() {
  return defaultBonus({
    towerSpd: 0,
    towerAtk: 0,
    towerHp: 0,
    towerDef: 0,
    towerCd: 0,
    elementAtk: 0,
    guildAtk: 0,
    guildHp: 0,
    guildDef: 0,
    guildCd: 0,
    leadSpd: 0,
    buffSpd: 0,
    useGuild: false,
    useElementTower: false,
    grind: true,
  });
}

function toCoreStats(stats: Pick<Stats, keyof Core30Stats>): Core30Stats {
  return {
    hp: stats.hp,
    atk: stats.atk,
    def: stats.def,
    spd: stats.spd,
    cr: stats.cr,
    cd: stats.cd,
    res: stats.res,
    acc: stats.acc,
  };
}

interface UnitState {
  unit: RtaCore30Candidate;
  name: string;
  base: ReturnType<typeof baseStats>;
  artifacts: Artifact[];
  artVec: Float64Array;
  fourSet: number;
  twoSet: number;
  mains: { 2: number; 4: number; 6: number };
  slotSet: number[];
  slotMainT: number[];
  curIdx: number[];
  prevRuneIds: number[];
  target: Core30Stats;
  floor: Core30Stats;
  weights: Record<keyof Core30Stats, number>;
  cands: number[][];
  rank: number;
}

/** 符文的累計向量（固定長度 11，順序同 ACC_FIELDS） */
function runeVector(rune: Rune): Float64Array {
  const acc = emptyAccum();
  addRuneToAccum(acc, rune, true);
  const vec = new Float64Array(VEC_SIZE);
  for (let i = 0; i < VEC_SIZE; i++) vec[i] = acc[ACC_FIELDS[i]];
  return vec;
}

/** 神器提供的固定體力／攻擊／防禦 */
function artifactVector(artifacts: Artifact[]): Float64Array {
  const acc = emptyAccum();
  for (const art of artifacts) addArtifactToAccum(acc, art);
  const vec = new Float64Array(VEC_SIZE);
  for (let i = 0; i < VEC_SIZE; i++) vec[i] = acc[ACC_FIELDS[i]];
  return vec;
}

/**
 * 由累計向量算出面板。暴走／絕望／意志都沒有套裝數值加成，
 * 所以公式與 statsForRunes 相同（套裝加成項為 0）。
 */
function statsFromVec(base: ReturnType<typeof baseStats>, vec: ArrayLike<number>): Core30Stats {
  const pctHp = vec[0];
  const flatHp = vec[1];
  const pctAtk = vec[2];
  const flatAtk = vec[3];
  const pctDef = vec[4];
  const flatDef = vec[5];
  const flatSpd = vec[6];
  const flatCr = vec[7];
  const flatCd = vec[8];
  const flatRes = vec[9];
  const flatAcc = vec[10];
  return {
    hp: base.hp + Math.ceil((base.hp * pctHp) / 100) + flatHp,
    atk: base.atk + Math.ceil((base.atk * pctAtk) / 100) + flatAtk,
    def: base.def + Math.ceil((base.def * pctDef) / 100) + flatDef,
    spd: base.spd + flatSpd,
    cr: Math.min(100, base.cr + flatCr),
    cd: base.cd + flatCd,
    res: Math.min(100, base.res + flatRes),
    acc: Math.min(100, base.acc + flatAcc),
  };
}

function isDps(target: Core30Stats): boolean {
  return target.cr >= 70 || target.cd >= 100;
}

/** 角色加權分數（與目前數值相比；目前 = 0）。 */
function weightsOf(target: Core30Stats, speedWeight: number): Record<keyof Core30Stats, number> {
  const dps = isDps(target);
  return {
    spd: speedWeight,
    hp: 1,
    def: 1,
    atk: dps ? 1 : 0.1,
    cr: dps ? 1 : 0.05,
    cd: dps ? 0.4 : 0.03,
    acc: target.acc >= 40 ? 0.6 : 0.05,
    res: target.res >= 40 ? 0.4 : 0.08,
  };
}

function qualityOf(weights: Record<keyof Core30Stats, number>, target: Core30Stats, stats: Core30Stats): number {
  return (
    weights.hp * (stats.hp / Math.max(1, target.hp) - 1) * 100 +
    weights.atk * (stats.atk / Math.max(1, target.atk) - 1) * 100 +
    weights.def * (stats.def / Math.max(1, target.def) - 1) * 100 +
    weights.spd * (stats.spd / Math.max(1, target.spd) - 1) * 100 +
    weights.cr * (stats.cr - target.cr) +
    weights.cd * (stats.cd - target.cd) +
    weights.acc * (stats.acc - target.acc) +
    weights.res * (stats.res - target.res)
  );
}

/** 依樓地板規則檢查數值；回傳未達標的項目（空陣列 = 符合）。 */
function floorViolations(unit: UnitState, stats: Core30Stats): (keyof Core30Stats)[] {
  const bad: (keyof Core30Stats)[] = [];
  for (const key of STAT_KEYS) if (stats[key] < unit.floor[key]) bad.push(key);
  return bad;
}

function diffFrom(target: Core30Stats, stats: Core30Stats): Core30Stats {
  return {
    hp: stats.hp - target.hp,
    atk: stats.atk - target.atk,
    def: stats.def - target.def,
    spd: stats.spd - target.spd,
    cr: stats.cr - target.cr,
    cd: stats.cd - target.cd,
    res: stats.res - target.res,
    acc: stats.acc - target.acc,
  };
}

function clampTolerance(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return RTA_CORE30_DEFAULT_TOLERANCE;
  return Math.max(0, Math.min(0.15, value));
}

/**
 * 同時為核心魔靈配符。回傳每隻的新舊符文、面板與加權分數變化。
 * 找不到任何符合條件的魔靈時會丟出 Error（訊息為繁體中文，可直接顯示給使用者）。
 */
export function optimizeRtaCore30(
  account: Account,
  monsters: ReadonlyMap<number, Monster>,
  options: RtaCore30Options = {},
): RtaCore30Result {
  const t0 = Date.now();
  const tolerance = clampTolerance(options.tolerance);
  const speedWeight =
    options.speedWeight != null && Number.isFinite(options.speedWeight) && options.speedWeight > 0
      ? Math.min(20, options.speedWeight)
      : RTA_CORE30_DEFAULT_SPEED_WEIGHT;
  const limit = Math.max(1, Math.min(RTA_CORE30_LIMIT, Math.round(options.limit ?? RTA_CORE30_LIMIT)));
  const candidates = findRtaCore30Candidates(account, monsters);
  if (candidates.length === 0) {
    throw new Error(
      "找不到符合條件的核心魔靈：需要在 RTA 最愛中，且目前 RTA 配裝是「暴走 4 件 + 意志 2 件」或「絕望 4 件 + 意志 2 件」。",
    );
  }

  const warnings: string[] = [];
  let picked: RtaCore30Candidate[];
  let requestedCount = candidates.length;
  const requested = options.units?.filter((item) => String(item).trim().length > 0) ?? [];
  if (requested.length > 0) {
    const byName = new Map<string, RtaCore30Candidate>();
    for (const c of candidates) {
      // 可以用英文名（Lushen）、中文名（風小丑）或完整顯示名稱指定
      for (const value of [c.monster.en, c.monster.zh, c.monster.name]) {
        const key = value?.trim().toLowerCase();
        if (key && !byName.has(key)) byName.set(key, c);
      }
    }
    const out: RtaCore30Candidate[] = [];
    const seen = new Set<number>();
    const missing: string[] = [];
    for (const item of requested) {
      const text = String(item).trim();
      const candidate = typeof item === "number" || /^\d+$/.test(text)
        ? candidates.find((c) => c.unitId === Number(text))
        : byName.get(text.toLowerCase());
      if (!candidate) {
        missing.push(text);
        continue;
      }
      if (seen.has(candidate.unitId)) continue;
      seen.add(candidate.unitId);
      out.push({ ...candidate, favoriteIndex: out.length });
    }
    if (missing.length > 0) {
      warnings.push(
        `下列魔靈不是「RTA 最愛且目前配裝為暴走/絕望 4 件 + 意志 2 件」，已略過：${missing.join("、")}。`,
      );
    }
    picked = out;
    requestedCount = out.length;
    if (picked.length === 0) {
      throw new Error(`指定的魔靈都不符合核心條件：${missing.join("、")}。`);
    }
  } else {
    picked = candidates.slice(0, limit);
    requestedCount = candidates.length;
    if (candidates.length > limit) {
      warnings.push(
        `符合條件的核心魔靈有 ${candidates.length} 隻，超過上限 ${limit} 隻，已依 RTA 最愛順序取前 ${limit} 隻；可用 --units 指定。`,
      );
    }
  }

  // ── 符文池：只用暴走／絕望／意志 ──
  const poolRunes: Rune[] = [];
  const poolVec: Float64Array[] = [];
  const runeVec = new Map<number, Float64Array>();
  for (const rune of account.runes) {
    if (!CORE30_SETS.has(rune.set)) continue;
    const vec = runeVector(rune);
    poolVec.push(vec);
    poolRunes.push(rune);
    runeVec.set(rune.id, vec);
  }
  const poolSize = poolRunes.length;
  const idToIdx = new Map<number, number>();
  poolRunes.forEach((rune, index) => idToIdx.set(rune.id, index));

  // ── 建立每隻的模板、樓地板、候選符文 ──
  const rtaBonus = core30RtaBonus();
  const artifactMap = new Map(account.artifacts.map((art) => [art.id, art]));
  const loadouts = account.rta?.loadouts ?? {};
  const built: UnitState[] = [];
  for (const candidate of picked) {
    const { unit, monster, fourSet, runes } = candidate;
    const base = baseStats(monster, unit.stars, unit.level);
    const artifacts = (loadouts[unit.id]?.artifacts ?? [])
      .map((id) => artifactMap.get(id))
      .filter((art): art is Artifact => !!art);
    const target = toCoreStats(statsForRunes(base, runes, rtaBonus, true, false, artifacts));
    const floor: Core30Stats = {
      hp: Math.floor(target.hp * (1 - tolerance)),
      atk: Math.floor(target.atk * (1 - tolerance)),
      def: Math.floor(target.def * (1 - tolerance)),
      spd: target.spd,
      cr: target.cr,
      cd: Math.floor(target.cd * (1 - tolerance)),
      res: target.res,
      acc: target.acc,
    };
    const slotSet: number[] = [];
    const slotMainT: number[] = [];
    const curIdx: number[] = [];
    for (const rune of runes) {
      if (!CORE30_SETS.has(rune.set)) throw new Error(`${monster.name} 的符文不屬於暴走/絕望/意志。`);
      slotSet[rune.slot] = rune.set;
      slotMainT[rune.slot] = rune.main.t;
      const idx = idToIdx.get(rune.id);
      if (idx == null) throw new Error(`${monster.name} 的 ${rune.slot} 號符文不在符文池中。`);
      curIdx[rune.slot] = idx;
    }
    const state: UnitState = {
      unit: candidate,
      name: monster.name,
      base,
      artifacts,
      artVec: artifactVector(artifacts),
      fourSet,
      twoSet: RTA_CORE30_SET.WILL,
      mains: { 2: slotMainT[2], 4: slotMainT[4], 6: slotMainT[6] },
      slotSet,
      slotMainT,
      curIdx,
      prevRuneIds: runes.map((r) => r.id),
      target,
      floor,
      weights: weightsOf(target, speedWeight),
      cands: [],
      rank: 0,
    };
    // 驗證快速公式與 statsForRunes 一致
    const sum = state.artVec.slice();
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const vec = poolVec[curIdx[slot]];
      for (let k = 0; k < VEC_SIZE; k++) sum[k] += vec[k];
    }
    const fast = statsFromVec(base, sum);
    for (const key of STAT_KEYS) {
      if (fast[key] !== target[key]) {
        throw new Error(`內部數值計算不一致（${monster.name} ${key}：${fast[key]} vs ${target[key]}）。`);
      }
    }
    built.push(state);
  }

  // 速度順序：由目前速度快到慢（同速依挑選順序）
  built.sort((a, b) => b.target.spd - a.target.spd || a.unit.favoriteIndex - b.unit.favoriteIndex);
  const units: UnitState[] = built;
  const n = units.length;
  for (let i = 0; i < n; i++) units[i].rank = i;

  // 每隻每個位置的候選符文
  for (const u of units) {
    u.cands = new Array(7);
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const set = u.slotSet[slot];
      const mainT = u.slotMainT[slot];
      const list: number[] = [];
      for (let i = 0; i < poolSize; i++) {
        const rune = poolRunes[i];
        if (rune.slot === slot && rune.set === set && rune.main.t === mainT) list.push(i);
      }
      u.cands[slot] = list;
    }
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      if (!u.cands[slot].includes(u.curIdx[slot])) throw new Error(`${u.name} 的 ${slot} 號符文找不到可用候選。`);
    }
  }

  // ── 狀態（目前配裝） ──
  const assign: number[][] = units.map((u) => {
    const row: number[] = new Array(7).fill(-1);
    for (const slot of [1, 2, 3, 4, 5, 6]) row[slot] = u.curIdx[slot];
    return row;
  });
  const holder = new Int32Array(poolSize).fill(-1);
  const vec: Float64Array[] = units.map(() => new Float64Array(VEC_SIZE));
  const stats: Core30Stats[] = units.map(() => ({ hp: 0, atk: 0, def: 0, spd: 0, cr: 0, cd: 0, res: 0, acc: 0 }));
  const quality: number[] = new Array<number>(n).fill(0);
  for (let ui = 0; ui < n; ui++) {
    const u = units[ui];
    const v = u.artVec.slice();
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const idx = assign[ui][slot];
      holder[idx] = ui;
      const rv = poolVec[idx];
      for (let k = 0; k < VEC_SIZE; k++) v[k] += rv[k];
    }
    vec[ui] = v;
    stats[ui] = statsFromVec(u.base, v);
    quality[ui] = qualityOf(u.weights, u.target, stats[ui]);
  }
  const rankToIdx: number[] = new Array<number>(n);
  for (let i = 0; i < n; i++) rankToIdx[units[i].rank] = i;

  const orderViolationAfter = (changed: Map<number, number>): number => {
    const pairs = new Set<number>();
    for (const ui of changed.keys()) {
      const rank = units[ui].rank;
      if (rank > 0) pairs.add(rank - 1);
      if (rank < n - 1) pairs.add(rank);
    }
    let violation = 0;
    for (const a of pairs) {
      const ia = rankToIdx[a];
      const ib = rankToIdx[a + 1];
      const sa = changed.has(ia) ? (changed.get(ia) as number) : stats[ia].spd;
      const sb = changed.has(ib) ? (changed.get(ib) as number) : stats[ib].spd;
      if (sa < sb) violation += sb - sa;
    }
    return violation;
  };

  const EPS = 1e-9;
  const sumsWith = (ui: number, slot: number, newIdx: number): Float64Array => {
    const oldIdx = assign[ui][slot];
    const v = vec[ui].slice();
    const oldVec = poolVec[oldIdx];
    const newVec = poolVec[newIdx];
    for (let k = 0; k < VEC_SIZE; k++) v[k] += newVec[k] - oldVec[k];
    return v;
  };

  interface BestMove {
    delta: number;
    type: "replace" | "swap" | "steal";
    ui: number;
    slot: number;
    h: number;
    r1: number;
    r2: number;
    r3: number;
    vU: Float64Array;
    vH: Float64Array | null;
    stU: Core30Stats;
    stH: Core30Stats | null;
  }

  let anyImprove = true;
  let accepted = 0;
  while (anyImprove && accepted < 50_000) {
    anyImprove = false;
    for (let ui = 0; ui < n; ui++) {
      for (const slot of [1, 2, 3, 4, 5, 6]) {
        const r1 = assign[ui][slot];
        const u = units[ui];
        let best: BestMove | null = null;
        const consider = (move: BestMove) => {
          if (move.delta > (best?.delta ?? EPS)) best = move;
        };
        for (const r2 of u.cands[slot]) {
          if (r2 === r1) continue;
          const h = holder[r2];
          if (h === -1) {
            const vU = sumsWith(ui, slot, r2);
            const stU = statsFromVec(u.base, vU);
            if (floorViolations(u, stU).length > 0) continue;
            if (stU.spd !== stats[ui].spd && orderViolationAfter(new Map([[ui, stU.spd]])) > 0) continue;
            const delta = qualityOf(u.weights, u.target, stU) - quality[ui];
            if (delta > EPS) consider({ delta, type: "replace", ui, slot, h: -1, r1, r2, r3: -1, vU, vH: null, stU, stH: null });
            continue;
          }
          const uh = units[h];
          const swapOk =
            poolRunes[r1].slot === slot &&
            poolRunes[r1].set === uh.slotSet[slot] &&
            poolRunes[r1].main.t === uh.slotMainT[slot];
          if (swapOk) {
            const vU = sumsWith(ui, slot, r2);
            const stU = statsFromVec(u.base, vU);
            const vH = sumsWith(h, slot, r1);
            const stH = statsFromVec(uh.base, vH);
            if (floorViolations(u, stU).length === 0 && floorViolations(uh, stH).length === 0) {
              const changed = new Map<number, number>();
              if (stU.spd !== stats[ui].spd) changed.set(ui, stU.spd);
              if (stH.spd !== stats[h].spd) changed.set(h, stH.spd);
              if (changed.size === 0 || orderViolationAfter(changed) === 0) {
                const delta =
                  qualityOf(u.weights, u.target, stU) +
                  qualityOf(uh.weights, uh.target, stH) -
                  quality[ui] -
                  quality[h];
                if (delta > EPS) consider({ delta, type: "swap", ui, slot, h, r1, r2, r3: -1, vU, vH, stU, stH });
              }
            }
          }
          // 搶走 h 的符文：h 改拿這個位置最好的未使用符文 r3
          const vU = sumsWith(ui, slot, r2);
          const stU = statsFromVec(u.base, vU);
          if (floorViolations(u, stU).length > 0) continue;
          const baseH = vec[h];
          const rv2 = poolVec[r2];
          let bestR3 = -1;
          let bestVH: Float64Array | null = null;
          let bestStH: Core30Stats | null = null;
          let bestQH = -Infinity;
          for (const r3 of uh.cands[slot]) {
            if (holder[r3] !== -1 || r3 === r2) continue;
            const rv3 = poolVec[r3];
            const vH = new Float64Array(VEC_SIZE);
            for (let k = 0; k < VEC_SIZE; k++) vH[k] = baseH[k] - rv2[k] + rv3[k];
            const stH = statsFromVec(uh.base, vH);
            if (floorViolations(uh, stH).length > 0) continue;
            const qH = qualityOf(uh.weights, uh.target, stH);
            if (qH > bestQH) {
              bestQH = qH;
              bestR3 = r3;
              bestVH = vH;
              bestStH = stH;
            }
          }
          if (bestR3 >= 0 && bestVH && bestStH) {
            const changed = new Map<number, number>();
            if (stU.spd !== stats[ui].spd) changed.set(ui, stU.spd);
            if (bestStH.spd !== stats[h].spd) changed.set(h, bestStH.spd);
            if (changed.size === 0 || orderViolationAfter(changed) === 0) {
              const delta =
                qualityOf(u.weights, u.target, stU) + bestQH - quality[ui] - quality[h];
              if (delta > EPS) {
                consider({
                  delta,
                  type: "steal",
                  ui,
                  slot,
                  h,
                  r1,
                  r2,
                  r3: bestR3,
                  vU,
                  vH: bestVH,
                  stU,
                  stH: bestStH,
                });
              }
            }
          }
        }
        if (!best) continue;
        const move = best as BestMove;
        if (move.type === "replace") {
          holder[move.r1] = -1;
          holder[move.r2] = ui;
          assign[ui][slot] = move.r2;
          vec[ui] = move.vU;
          stats[ui] = move.stU;
          quality[ui] = qualityOf(u.weights, u.target, move.stU);
        } else if (move.type === "swap") {
          holder[move.r1] = move.h;
          holder[move.r2] = ui;
          assign[ui][slot] = move.r2;
          assign[move.h][slot] = move.r1;
          vec[move.ui] = move.vU;
          stats[move.ui] = move.stU;
          quality[move.ui] = qualityOf(units[move.ui].weights, units[move.ui].target, move.stU);
          vec[move.h] = move.vH as Float64Array;
          stats[move.h] = move.stH as Core30Stats;
          quality[move.h] = qualityOf(units[move.h].weights, units[move.h].target, move.stH as Core30Stats);
        } else {
          holder[move.r1] = -1;
          holder[move.r2] = ui;
          holder[move.r3] = move.h;
          assign[move.ui][slot] = move.r2;
          assign[move.h][slot] = move.r3;
          vec[move.ui] = move.vU;
          stats[move.ui] = move.stU;
          quality[move.ui] = qualityOf(units[move.ui].weights, units[move.ui].target, move.stU);
          vec[move.h] = move.vH as Float64Array;
          stats[move.h] = move.stH as Core30Stats;
          quality[move.h] = qualityOf(units[move.h].weights, units[move.h].target, move.stH as Core30Stats);
        }
        accepted += 1;
        anyImprove = true;
      }
    }
  }

  // ── 驗證與整理結果 ──
  const used = new Set<number>();
  for (let ui = 0; ui < n; ui++) {
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const idx = assign[ui][slot];
      if (used.has(idx)) throw new Error("內部錯誤：同一個符文被分配給兩隻魔靈。");
      used.add(idx);
      const rune = poolRunes[idx];
      const u = units[ui];
      if (rune.slot !== slot || rune.set !== u.slotSet[slot] || rune.main.t !== u.slotMainT[slot]) {
        throw new Error("內部錯誤：符文的套裝或主屬性不符合該位置需求。");
      }
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    if (stats[i].spd < stats[i + 1].spd) throw new Error("內部錯誤：配符後速度順序改變。");
  }

  const results: RtaCore30UnitResult[] = units.map((u, ui) => {
    const runeIds: number[] = [];
    const changedSlots: number[] = [];
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const idx = assign[ui][slot];
      runeIds.push(poolRunes[idx].id);
      if (idx !== u.curIdx[slot]) changedSlots.push(slot);
    }
    const before = u.target;
    const after = stats[ui];
    const below: { key: keyof Core30Stats; delta: number }[] = [];
    for (const key of STAT_KEYS) {
      if (after[key] < before[key]) below.push({ key, delta: after[key] - before[key] });
    }
    return {
      unitId: u.unit.unitId,
      master: u.unit.monster.id,
      name: u.name,
      fourSet: u.fourSet,
      twoSet: u.twoSet,
      mains: { 2: u.mains[2], 4: u.mains[4], 6: u.mains[6] },
      speedRank: ui + 1,
      runeIds,
      previousRuneIds: u.prevRuneIds,
      changedSlots,
      stats: after,
      before,
      qualityGain: quality[ui],
      below,
    };
  });

  const qualityGain = results.reduce((sum, item) => sum + item.qualityGain, 0);
  return {
    units: results,
    poolSize,
    candidateCount: candidates.length,
    selectedCount: n,
    requestedCount,
    tolerance,
    speedWeight,
    qualityGain,
    unitsChanged: results.filter((item) => item.changedSlots.length > 0).length,
    runesChanged: results.reduce((sum, item) => sum + item.changedSlots.length, 0),
    warnings,
    elapsedMs: Date.now() - t0,
  };
}

/** 給報告 / UI 用的狀態文字。 */
export const RTA_CORE30_SET_LABEL: Record<number, string> = {
  [RTA_CORE30_SET.VIOLENT]: "暴走",
  [RTA_CORE30_SET.DESPAIR]: "絕望",
  [RTA_CORE30_SET.WILL]: "意志",
};

export const RTA_CORE30_MAIN_LABEL: Record<number, string> = {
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

export const RTA_CORE30_STAT_LABEL: Record<keyof Core30Stats, string> = {
  spd: "速度",
  hp: "體力",
  atk: "攻擊",
  def: "防禦",
  cr: "暴擊率",
  cd: "暴擊傷害",
  acc: "效果命中",
  res: "效果抵抗",
};

/** 兩組配裝之間的數值差（新 − 舊） */
export function core30StatDelta(before: Core30Stats, after: Core30Stats): Core30Stats {
  return diffFrom(before, after);
}

/** 只取需要的 StatKey（給型別檢查用） */
export const RTA_CORE30_STAT_KEYS: (keyof Core30Stats)[] = [...STAT_KEYS];
export type RtaCore30StatKey = keyof Core30Stats;
/** 對應到 stats.ts 的 StatKey，方便 UI 沿用 */
export const RTA_CORE30_STATKEY_MAP: Record<keyof Core30Stats, StatKey> = {
  hp: "hp",
  atk: "atk",
  def: "def",
  spd: "spd",
  cr: "cr",
  cd: "cd",
  res: "res",
  acc: "acc",
};
export type { Unit as RtaCore30Unit, Rune as RtaCore30Rune };

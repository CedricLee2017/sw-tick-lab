/** 數值計算：魔靈基礎值、符文加成、套裝、建築、Tick */
import {
  BUILDINGS,
  STAT_TYPES,
  SET_BY_ID,
  STAR_MAX,
  STAR_LEVEL_CAP,
  SUB_STAT_MAX,
  type StatKey,
} from "./constants";
import type { Artifact, BonusConfig, Monster, Rune, Stats, Unit } from "./types";
import { ARTIFACT_MAIN } from "./artifacts";

const MAX_STAT_NAME: Record<number, string> = {
  1: "HP flat",
  2: "HP%",
  3: "ATK flat",
  4: "ATK%",
  5: "DEF flat",
  6: "DEF%",
  8: "SPD",
  9: "CRate",
  10: "CDmg",
  11: "RES",
  12: "ACC",
};

export interface BaseStats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  cr: number;
  cd: number;
  res: number;
  acc: number;
}

/** 依星級 / 等級換算滿等數值 */
export function baseStats(m: Monster, stars = 6, level = 40): BaseStats {
  const s = Math.min(6, Math.max(1, Math.round(stars || 6)));
  const cap = STAR_LEVEL_CAP[s - 1];
  const lvl = Math.min(cap, Math.max(1, Math.round(level || cap)));
  const mult = 1 + ((STAR_MAX[s - 1] - 1) * (lvl - 1)) / (cap - 1);
  const f = mult / STAR_MAX[5];
  return {
    hp: Math.round(m.hp * f),
    atk: Math.round(m.atk * f),
    def: Math.round(m.def * f),
    spd: m.spd,
    cr: m.cr,
    cd: m.cd,
    res: m.res,
    acc: m.acc,
  };
}

/** 主屬性 6★ 最大值表（依屬性 type，g1→g6；與 SWOP / SWEX 一致） */
const MAIN_STAT_MAX: Record<number, number[]> = {
  // index 0 不使用；1~6 = g1~g6
  1: [0, 804, 1092, 1380, 1704, 2088, 2448],
  2: [0, 18, 20, 38, 43, 51, 63],
  3: [0, 54, 74, 93, 113, 135, 160],
  4: [0, 18, 20, 38, 43, 51, 63],
  5: [0, 54, 74, 93, 113, 136, 160],
  6: [0, 18, 20, 38, 43, 51, 63],
  8: [0, 18, 19, 25, 30, 39, 42],
  9: [0, 18, 20, 37, 41, 47, 58],
  10: [0, 20, 37, 43, 58, 65, 80],
  11: [0, 18, 20, 38, 44, 51, 64],
  12: [0, 18, 20, 38, 44, 51, 64],
};

/** 符文效率各屬性權重（key = 屬性 type id，1~12） */
export type RuneEffWeights = Record<number, number>;

/** SWOP 預設效率權重：固定體力／攻擊／防禦 0.5，其他屬性 1 */
export const SWOP_EFFICIENCY_WEIGHTS: RuneEffWeights = {
  1: 0.5,
  2: 1,
  3: 0.5,
  4: 1,
  5: 0.5,
  6: 1,
  8: 1,
  9: 1,
  10: 1,
  11: 1,
  12: 1,
};

/** 效率權重面板顯示順序與名稱（與 SWOP 的 EFFICIENCY WEIGHTS 相同） */
export const EFFICIENCY_WEIGHT_OPTIONS: { t: number; label: string; en: string }[] = [
  { t: 1, label: "固定體力", en: "HP flat" },
  { t: 2, label: "體力%", en: "HP%" },
  { t: 3, label: "固定攻擊", en: "ATK flat" },
  { t: 4, label: "攻擊%", en: "ATK%" },
  { t: 5, label: "固定防禦", en: "DEF flat" },
  { t: 6, label: "防禦%", en: "DEF%" },
  { t: 8, label: "速度", en: "SPD" },
  { t: 9, label: "暴擊率", en: "CRate" },
  { t: 10, label: "暴擊傷害", en: "CDmg" },
  { t: 12, label: "效果命中", en: "ACC" },
  { t: 11, label: "效果抵抗", en: "RES" },
];

/** 把任何來源的權重（含舊版 settings 或字串 key）補齊並限制在 0~3 */
export function normalizeEfficiencyWeights(
  weights?: Partial<Record<number | string, number>> | null,
): RuneEffWeights {
  const out: RuneEffWeights = { ...SWOP_EFFICIENCY_WEIGHTS };
  if (!weights) return out;
  const raw = weights as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    const t = Number(key);
    const v = raw[key] ?? raw[t];
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) {
      out[t] = Math.max(0, Math.min(3, Number(v)));
    }
  }
  return out;
}

let activeEfficiencyWeights: RuneEffWeights = { ...SWOP_EFFICIENCY_WEIGHTS };

export function getActiveEfficiencyWeights(): RuneEffWeights {
  return { ...activeEfficiencyWeights };
}

/** 設定目前套用到所有效率計算的權重（由 store 在載入設定 / 調整權重時呼叫） */
export function setActiveEfficiencyWeights(
  weights?: Partial<Record<number | string, number>> | null,
): RuneEffWeights {
  activeEfficiencyWeights = normalizeEfficiencyWeights(weights);
  return { ...activeEfficiencyWeights };
}

/**
 * 符文效率（與 SWOP 相同的公式，Barion 2.8 基準）：
 *
 *   ratio = 主屬性最大值（依星級 ÷ 6★ 最大值）
 *         + Σ(每條副屬性(含精煉) × 屬性權重 ÷ 6★ 同屬性最大值)
 *         + 固有屬性 × 屬性權重 ÷ 6★ 同屬性最大值
 *   current = ratio ÷ 2.8 × 100%
 *
 * 預設權重：固定體力／攻擊／防禦 0.5，其他屬性 1（可在符文頁調整）。
 * max 會再加上 +12 前尚未取得的強化次數（每少一次 +0.2 ÷ 2.8 × 100%）。
 */
export function runeEfficiency(
  rune: Rune,
  includeGrind = false,
  weights: Partial<Record<number | string, number>> = activeEfficiencyWeights,
): { current: number; max: number } {
  const w = weights === activeEfficiencyWeights ? activeEfficiencyWeights : normalizeEfficiencyWeights(weights);
  const grade = Math.min(6, Math.max(1, rune.grade || 6));
  let ratio = 0;

  const mainMax = MAIN_STAT_MAX[rune.main.t];
  if (mainMax) ratio += mainMax[grade] / mainMax[6];

  const add = (t: number, value: number) => {
    const name = MAX_STAT_NAME[t];
    const max = name ? SUB_STAT_MAX[name]?.g6 : undefined;
    if (!max) return;
    ratio += (value * (w[t] ?? 1)) / max;
  };
  for (const s of rune.subs) add(s.t, s.v + (includeGrind ? (s.g ?? 0) : 0));
  if (rune.prefix?.t) add(rune.prefix.t, rune.prefix.v);

  const current = (ratio / 2.8) * 100;
  const missingRolls = Math.max(Math.ceil((12 - (rune.level ?? 0)) / 3), 0);
  const max = current + ((missingRolls * 0.2) / 2.8) * 100;
  return { current, max };
}

/**
 * 遊戲內符文分數（社群反推公式，與遊戲顯示的「◆ 分數」一致）。
 *
 * 每條副屬性／固有屬性先除以該屬性的 6★ 上限，固定值再乘 0.35：
 *   體攻防% / 命中 / 抵抗 → 40
 *   速度 / 暴擊率 → 30
 *   暴擊傷害 → 35
 *   固定體力 → 1875；固定攻擊 / 防禦 → 100
 *
 * 不含主屬性與套裝效果；副屬性與固有屬性都計入，含精煉。
 */
const SCORE_DIVISOR: Record<number, number> = {
  2: 40, // 體力%
  4: 40, // 攻擊力%
  6: 40, // 防禦力%
  9: 30, // 暴擊率（6★ 副屬性上限 30%，與速度同權重）
  11: 40, // 效果抵抗
  12: 40, // 效果命中
  8: 30, // 速度
  10: 35, // 暴擊傷害
  1: 1875, // 固定體力
  3: 100, // 固定攻擊
  5: 100, // 固定防禦
};

const SCORE_FLAT_TYPES = new Set([1, 3, 5]);

/** 固定值在遊戲分數中的權重 */
export const RUNE_SCORE_FLAT_WEIGHT = 0.35;

/** 單一屬性數值對應的遊戲分數（未四捨五入） */
export function scoreOfStat(t: number, value: number): number {
  const divisor = SCORE_DIVISOR[t];
  if (!divisor) return 0;
  return (value / divisor) * 100 * (SCORE_FLAT_TYPES.has(t) ? RUNE_SCORE_FLAT_WEIGHT : 1);
}

/** 遊戲分數的原始值（未四捨五入） */
export function runeScoreRaw(rune: Rune, includeGrind = true): number {
  let total = 0;
  for (const s of rune.subs) total += scoreOfStat(s.t, s.v + (includeGrind ? (s.g ?? 0) : 0));
  if (rune.prefix?.t) total += scoreOfStat(rune.prefix.t, rune.prefix.v);
  return total;
}

/** 遊戲內符文分數（四捨五入到整數） */
export function runeScore(rune: Rune, includeGrind = true): number {
  return Math.round(runeScoreRaw(rune, includeGrind));
}

export interface StatAccum {
  flatHp: number;
  flatAtk: number;
  flatDef: number;
  flatSpd: number;
  flatCr: number;
  flatCd: number;
  flatRes: number;
  flatAcc: number;
  pctHp: number;
  pctAtk: number;
  pctDef: number;
  spdSet: number;
  sets: Record<number, number>;
}

export function emptyAccum(): StatAccum {
  return {
    flatHp: 0,
    flatAtk: 0,
    flatDef: 0,
    flatSpd: 0,
    flatCr: 0,
    flatCd: 0,
    flatRes: 0,
    flatAcc: 0,
    pctHp: 0,
    pctAtk: 0,
    pctDef: 0,
    spdSet: 0,
    sets: {},
  };
}

export function addRuneToAccum(a: StatAccum, rune: Rune, grind = true) {
  const apply = (t: number, v: number) => {
    const meta = STAT_TYPES[t];
    if (!meta) return;
    if (meta.pct) {
      if (meta.key === "hp") a.pctHp += v;
      else if (meta.key === "atk") a.pctAtk += v;
      else if (meta.key === "def") a.pctDef += v;
    } else {
      if (meta.key === "hp") a.flatHp += v;
      else if (meta.key === "atk") a.flatAtk += v;
      else if (meta.key === "def") a.flatDef += v;
      else if (meta.key === "spd") a.flatSpd += v;
      else if (meta.key === "cr") a.flatCr += v;
      else if (meta.key === "cd") a.flatCd += v;
      else if (meta.key === "res") a.flatRes += v;
      else if (meta.key === "acc") a.flatAcc += v;
    }
  };
  apply(rune.main.t, rune.main.v);
  if (rune.prefix?.t) apply(rune.prefix.t, rune.prefix.v);
  for (const s of rune.subs) apply(s.t, s.v + (grind ? s.g : 0));
  a.sets[rune.set] = (a.sets[rune.set] ?? 0) + 1;
}

/** 神器主效果（固定體力 / 攻擊 / 防禦）計入累計值 */
export function addArtifactToAccum(a: StatAccum, artifact: Artifact) {
  const meta = ARTIFACT_MAIN[artifact.main.t];
  if (!meta) return;
  if (meta.key === "hp") a.flatHp += artifact.main.v;
  else if (meta.key === "atk") a.flatAtk += artifact.main.v;
  else if (meta.key === "def") a.flatDef += artifact.main.v;
}

/** 無形套裝 id：可以補足 1 件缺失的套裝（每個魔靈限 1 顆） */
export const INTANGIBLE_SET_ID = 25;

/**
 * 實際生效的套裝件數：把「無形」符文補到缺 1 件的套裝上。
 *
 * 例如 3 件迅速 + 1 件無形 = 迅速 4 件（會套用速度 +25%），
 * 顯示與計算都用這個函式，才不會出現「面板有加成、文字卻寫 3 件」。
 *
 * `preferred` 是呼叫端指定的套裝需求（配符引擎的「指定套裝」），會優先補在這些套裝上；
 * 其餘情況補在「補了之後能多湊出一組、件數最多」的套裝（4 件套優先）。
 */
export function effectiveSetCounts(
  sets: Record<number, number>,
  preferred: { set: number; count: number }[] = [],
): Record<number, number> {
  const counts: Record<number, number> = { ...sets };
  let wild = counts[INTANGIBLE_SET_ID] ?? 0;
  delete counts[INTANGIBLE_SET_ID];

  // 1. 先滿足呼叫端指定的套裝需求
  for (const req of preferred) {
    if (wild <= 0) break;
    const def = SET_BY_ID[req.set];
    if (!def || def.pieces <= 0) continue;
    const have = counts[req.set] ?? 0;
    if (have < req.count && req.count - have === 1) {
      counts[req.set] = have + 1;
      wild--;
    }
  }

  // 2. 剩下的補在能多湊出一組的套裝上
  while (wild > 0) {
    let bestSet = 0;
    let bestPieces = 0;
    for (const [idStr, count] of Object.entries(counts)) {
      const id = Number(idStr);
      const def = SET_BY_ID[id];
      if (!def || def.pieces <= 1 || !def.stat || !def.value) continue;
      const gain = Math.floor((count + 1) / def.pieces) - Math.floor(count / def.pieces);
      if (gain <= 0) continue;
      if (def.pieces > bestPieces) {
        bestPieces = def.pieces;
        bestSet = id;
      }
    }
    if (!bestSet) break;
    counts[bestSet] += 1;
    wild--;
  }

  // 沒用到的無形仍然保留，讓畫面看得出符文還在
  if (wild > 0) counts[INTANGIBLE_SET_ID] = wild;
  return counts;
}

/** 套裝加成（祝福 15% HP 等）；無形符文會先補到缺少的套裝上 */
export function applySetBonuses(
  a: StatAccum,
  base: BaseStats,
  preferred: { set: number; count: number }[] = [],
) {
  for (const [idStr, count] of Object.entries(effectiveSetCounts(a.sets, preferred))) {
    const def = SET_BY_ID[Number(idStr)];
    if (!def || !def.stat || !def.value) continue;
    const times = def.pieces > 0 ? Math.floor(count / def.pieces) : 0;
    if (times <= 0) continue;
    const total = def.value * times;
    switch (def.stat) {
      case "hp":
        a.pctHp += total;
        break;
      case "atk":
        a.pctAtk += total;
        break;
      case "def":
        a.pctDef += total;
        break;
      case "spd":
        a.spdSet += Math.ceil((base.spd * total) / 100);
        break;
      case "cr":
        a.flatCr += total;
        break;
      case "cd":
        a.flatCd += total;
        break;
      case "acc":
        a.flatAcc += total;
        break;
      case "res":
        a.flatRes += total;
        break;
    }
  }
}

export function defaultBonus(partial: Partial<BonusConfig> = {}): BonusConfig {
  return {
    // 建築一律預設滿等（競技場圖騰 + 屬性塔 + 公會旗幟）
    towerSpd: 15,
    towerAtk: 20,
    towerHp: 20,
    towerDef: 20,
    towerCd: 25,
    elementAtk: 21,
    guildAtk: 20,
    guildHp: 20,
    guildDef: 20,
    guildCd: 25,
    leadSpd: 0,
    buffSpd: 0,
    // 與 SWOP 預設一致：一般建築全滿，公會旗幟預設不計入（可手動開啟）
    useGuild: false,
    useElementTower: true,
    grind: true,
    ...partial,
  };
}

export function tickOf(spd: number, rta = false): number {
  if (!spd || spd <= 0) return Infinity;
  const rate = rta ? 0.015 : 0.07;
  return Math.max(1, Math.ceil(100 / (spd * rate) - 1e-9));
}

/** 達到指定 tick 所需最低速度 */
export function speedForTick(tick: number, rta = false): number {
  const rate = rta ? 0.015 : 0.07;
  if (!tick || tick <= 0) return Infinity;
  return Math.ceil(100 / (tick * rate) - 1e-9);
}

/**
 * 結算面板數值。
 *
 * `withSkills = false`（預設）＝遊戲內魔靈面板：只有符文 / 套裝加成，
 * 不含召喚師技能（battle / guild）與競技場、屬性塔等實戰加成。
 *
 * `withSkills = true` ＝實戰數值：再加上一般召喚師技能、競技場圖騰、屬性塔，
 * 以及（`useGuild` 開啟時）公會技能。傷害與 EHP 一律用這個版本。
 *
 * 速度分成兩種：
 *  - `panelSpd`：遊戲內魔靈面板速度，只有基礎 + 符文 + 套裝。
 *  - `spd`：戰鬥有效速度，再加競技場速度圖騰、隊長技與速度 Buff；Tick 用這個。
 * 其餘數值（HP / ATK / DEF / CD）的 `withSkills` 語意不變。
 */
export function finalizeStats(
  base: BaseStats,
  a: StatAccum,
  bonus: BonusConfig,
  rta = false,
  withSkills = false,
): Stats {
  const guild = withSkills && bonus.useGuild;
  const pctHp = a.pctHp + (withSkills ? (bonus.towerHp ?? 0) + (guild ? bonus.guildHp : 0) : 0);
  const pctAtk =
    a.pctAtk +
    (withSkills
      ? (bonus.towerAtk ?? 0) + (guild ? bonus.guildAtk : 0) + (bonus.useElementTower ? bonus.elementAtk ?? 0 : 0)
      : 0);
  const pctDef = a.pctDef + (withSkills ? (bonus.towerDef ?? 0) + (guild ? bonus.guildDef : 0) : 0);
  const pctSpd = (bonus.towerSpd ?? 0) + bonus.leadSpd + bonus.buffSpd;

  const hp = base.hp + Math.ceil((base.hp * pctHp) / 100) + a.flatHp;
  const atk = base.atk + Math.ceil((base.atk * pctAtk) / 100) + a.flatAtk;
  const def = base.def + Math.ceil((base.def * pctDef) / 100) + a.flatDef;
  const panelSpd = base.spd + a.spdSet + a.flatSpd;
  const spd = panelSpd + Math.ceil((base.spd * pctSpd) / 100);
  const cr = Math.min(100, base.cr + a.flatCr);
  const cd = base.cd + a.flatCd + (withSkills ? (bonus.towerCd ?? 0) + (guild ? bonus.guildCd : 0) : 0);
  const res = Math.min(100, base.res + a.flatRes);
  const acc = Math.min(100, base.acc + a.flatAcc);
  const ehp = Math.floor((hp * (1140 + 3.5 * def)) / 1000);

  return { hp, atk, def, spd, panelSpd, cr, cd, res, acc, ehp, tick: tickOf(spd, rta) };
}

export function statsForRunes(
  base: BaseStats,
  runes: Rune[],
  bonus: BonusConfig,
  rta = false,
  withSkills = false,
  artifacts: Artifact[] = [],
): Stats {
  const a = emptyAccum();
  for (const r of runes) addRuneToAccum(a, r, bonus.grind);
  for (const art of artifacts) addArtifactToAccum(a, art);
  applySetBonuses(a, base);
  return finalizeStats(base, a, bonus, rta, withSkills);
}

/**
 * 只算 EHP（含一般召喚師技能；`withGuild` 時再加上公會技能）。
 * 配符結果池要為每一組同時保留「含一般技能」與「含公會技能」兩種 EHP，
 * 用這個函式比完整呼叫 finalizeStats 便宜，數值與 finalizeStats(withSkills=true) 相同。
 */
export function ehpWithSkills(base: BaseStats, a: StatAccum, bonus: BonusConfig, withGuild = false): number {
  const pctHp = a.pctHp + (bonus.towerHp ?? 0) + (withGuild ? bonus.guildHp : 0);
  const pctDef = a.pctDef + (bonus.towerDef ?? 0) + (withGuild ? bonus.guildDef : 0);
  const hp = base.hp + Math.ceil((base.hp * pctHp) / 100) + a.flatHp;
  const def = base.def + Math.ceil((base.def * pctDef) / 100) + a.flatDef;
  return Math.floor((hp * (1140 + 3.5 * def)) / 1000);
}

export function setSummary(sets: Record<number, number>): string {
  return Object.entries(sets)
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id, c]) => `${SET_BY_ID[Number(id)]?.name ?? "?"}×${c}`)
    .join(" · ");
}

/** 依建築等級表換算加成 % */
export function buildingPct(id: number, level: number): number {
  const def = BUILDINGS[id];
  if (!def || level <= 0) return 0;
  return def.max[Math.min(def.max.length, Math.floor(level)) - 1] ?? 0;
}

/** 由帳號資料建立建築加成（競技場圖騰 + 公會旗幟） */
export function bonusFromBuildings(
  buildings: { id: number; level: number }[],
  base: Partial<BonusConfig> = {},
): BonusConfig {
  const b = defaultBonus(base);
  if (buildings.length === 0) return b;
  const levelOf = (id: number) => buildings.find((x) => x.id === id)?.level ?? 0;

  b.towerSpd = buildingPct(7, levelOf(7));
  b.towerAtk = buildingPct(9, levelOf(9));
  b.towerDef = buildingPct(10, levelOf(10));
  b.towerHp = buildingPct(11, levelOf(11));
  b.towerCd = buildingPct(8, levelOf(8));
  b.guildAtk = buildingPct(17, levelOf(17));
  b.guildCd = buildingPct(18, levelOf(18));
  b.guildHp = buildingPct(19, levelOf(19));
  b.guildDef = buildingPct(20, levelOf(20));
  b.useGuild = [17, 18, 19, 20].some((id) => levelOf(id) > 0);
  return b;
}

export function unitRunes(unit: Unit | undefined, runeMap: Map<number, Rune>): Rune[] {
  if (!unit) return [];
  return unit.runes.map((id) => runeMap.get(id)).filter(Boolean) as Rune[];
}

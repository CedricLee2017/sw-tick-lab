/**
 * 世界王「鎖定前 N 隻、只強化最尾 M 隻」分析。
 *
 * 計分公式（2026-11 以三份存檔驗算，係數約 5.8／場）：
 *   戰鬥力 = HP/16 + ATK + DEF + 4 ×（SPD + 暴率 + 暴傷 + 抵抗 + 命中）
 *   每日傷害 ≈ 17.4 × 戰鬥力（3 場）
 *
 * 這裡只做「建議」：不改動存檔，也不會使用被鎖定魔靈身上的符文 / 神器。
 * 預設不動神器（公式只計主屬固定值，無法正確評估追傷副屬）。
 */
import type { StatKey } from "./constants";
import { STAT_TYPES } from "./constants";
import { baseStats, statsForRunes } from "./stats";
import type { Account, Artifact, BonusConfig, Monster, Rune, Stats, Unit } from "./types";

/** 每場傷害 ≈ 5.8 × 戰鬥力 */
export const WB_DAMAGE_PER_POWER = 5.8;
/** 每日 3 場 */
export const WB_BATTLES_PER_DAY = 3;
/** 每日傷害 ≈ 17.4 × 戰鬥力 */
export const WB_DAILY_PER_POWER = WB_DAMAGE_PER_POWER * WB_BATTLES_PER_DAY;

/** 世界王戰鬥力（與驗算公式一致） */
export function worldBossPower(stats: Stats): number {
  return (
    stats.hp / 16 +
    stats.atk +
    stats.def +
    (stats.spd + stats.cr + stats.cd + stats.res + stats.acc) * 4
  );
}

export interface WbUpgradeOptions {
  /** 要分析的魔靈（通常是世界王出戰的 60 隻） */
  unitIds: number[];
  /** 依目前戰鬥力由高到低，鎖定前 N 隻（不用它們的符文 / 神器） */
  lockCount: number;
  /** 只強化接下來 M 隻（最尾 M 隻）；0 = 其餘全部 */
  improveCount: number;
  bonus: BonusConfig;
  /** 不使用的符文（例如已排除的符文） */
  excludedRunes?: readonly number[];
  /** 是否也調換神器（預設 false；公式無法評估追傷副屬） */
  allowArtifacts?: boolean;
  monsterOf: (master: number) => Monster | undefined;
  /** 每個位置最多評估幾顆符文（預設 80；越大越慢但越準） */
  candidateLimit?: number;
  /** 局部搜尋來回次數（預設 3） */
  maxPasses?: number;
}

export interface WbRuneChange {
  slot: number;
  from?: Rune;
  to?: Rune;
}

export interface WbArtifactChange {
  type: 1 | 2;
  from?: Artifact;
  to?: Artifact;
}

export interface WbUnitUpgrade {
  unit: Unit;
  monster: Monster;
  beforePower: number;
  afterPower: number;
  beforeStats: Stats;
  afterStats: Stats;
  beforeRunes: Rune[];
  afterRunes: Rune[];
  beforeArtifacts: Artifact[];
  afterArtifacts: Artifact[];
  runeChanges: WbRuneChange[];
  artifactChanges: WbArtifactChange[];
}

export interface WbLockedUnit {
  unit: Unit;
  monster: Monster;
  power: number;
}

export interface WbUpgradePlan {
  locked: WbLockedUnit[];
  upgrades: WbUnitUpgrade[];
  /** 分析範圍（鎖定 + 強化）的戰鬥力 */
  totalBefore: number;
  totalAfter: number;
  /** 只計最尾 M 隻 */
  improveBefore: number;
  improveAfter: number;
  /** 預估每日 / 每場傷害增加 */
  dailyGain: number;
  perBattleGain: number;
  /** 安全檢查：是否有用到鎖定魔靈的符文 / 神器 */
  usedLockedRunes: number;
  usedLockedArtifacts: number;
  runeSwaps: number;
}

interface Entry {
  unit: Unit;
  monster: Monster;
  runes: Rune[];
  artifacts: Artifact[];
  power: number;
  stats: Stats;
}

const ARCH_STYLE: Record<string, number> = { Attack: 1, Defense: 2, HP: 3, Support: 4 };

/** 單顆符文對某隻魔靈的快速貢獻估值（只用來挑候選，最後仍會算完整套裝） */
function runeContribution(rune: Rune, base: { hp: number; atk: number; def: number }): number {
  let sum = 0;
  const add = (t: number, value: number) => {
    const meta = STAT_TYPES[t];
    if (!meta) return;
    const key = meta.key as StatKey;
    const baseValue = key === "hp" || key === "atk" || key === "def" ? base[key] : 0;
    const amount = meta.pct ? (value / 100) * baseValue : value;
    if (key === "hp") sum += amount / 16;
    else if (key === "atk" || key === "def") sum += amount;
    else sum += amount * 4; // spd / cr / cd / res / acc
  };
  add(rune.main.t, rune.main.v);
  if (rune.prefix?.t) add(rune.prefix.t, rune.prefix.v);
  for (const s of rune.subs) add(s.t, s.v + (s.g ?? 0));
  return sum;
}

export function planWorldBossUpgrade(
  account: Account,
  opts: WbUpgradeOptions,
): WbUpgradePlan | null {
  const unitMap = new Map(account.units.map((u) => [u.id, u]));
  const runeMap = new Map(account.runes.map((r) => [r.id, r]));
  const artMap = new Map(account.artifacts.map((a) => [a.id, a]));
  const excluded = new Set(opts.excludedRunes ?? []);

  const entries: Entry[] = [];
  for (const id of [...new Set(opts.unitIds)]) {
    const unit = unitMap.get(id);
    const monster = unit ? opts.monsterOf(unit.master) : undefined;
    if (!unit || !monster) continue;
    const runes = (unit.runes ?? [])
      .map((rid) => runeMap.get(rid))
      .filter((r): r is Rune => !!r)
      .sort((a, b) => a.slot - b.slot);
    const artifacts = (unit.artifacts ?? [])
      .map((aid) => artMap.get(aid))
      .filter((a): a is Artifact => !!a);
    const stats = statsForRunes(baseStats(monster, unit.stars, unit.level), runes, opts.bonus, false, true, artifacts);
    entries.push({
      unit,
      monster,
      runes,
      artifacts,
      stats,
      power: worldBossPower(stats),
    });
  }
  if (entries.length === 0) return null;

  entries.sort((a, b) => b.power - a.power);
  const lockCount = Math.max(0, Math.min(entries.length, Math.round(opts.lockCount)));
  const improveCount = Math.max(0, Math.round(opts.improveCount));
  const locked = entries.slice(0, lockCount);
  const improve = (improveCount > 0 ? entries.slice(lockCount, lockCount + improveCount) : entries.slice(lockCount));
  if (improve.length === 0) return null;

  const lockedRunes = new Set(locked.flatMap((e) => e.runes.map((r) => r.id)));
  const lockedArtifacts = new Set(locked.flatMap((e) => e.artifacts.map((a) => a.id)));
  const usedRunes = new Set(lockedRunes);
  for (const e of improve) for (const r of e.runes) usedRunes.add(r.id);
  const usedArtifacts = new Set(lockedArtifacts);
  for (const e of improve) for (const a of e.artifacts) usedArtifacts.add(a.id);

  const beforeById = new Map(improve.map((e) => [e.unit.id, e.power]));
  const beforeRunes = new Map(improve.map((e) => [e.unit.id, [...e.runes]]));
  const beforeArtifacts = new Map(improve.map((e) => [e.unit.id, [...e.artifacts]]));

  // 可用符文：排除鎖定 / 排除清單
  const runesBySlot = new Map<number, Rune[]>();
  for (const r of account.runes) {
    if (lockedRunes.has(r.id) || excluded.has(r.id)) continue;
    const list = runesBySlot.get(r.slot) ?? [];
    list.push(r);
    runesBySlot.set(r.slot, list);
  }
  const availableArtifacts = account.artifacts.filter((a) => !lockedArtifacts.has(a.id));

  const candidateLimit = Math.max(10, Math.min(300, Math.round(opts.candidateLimit ?? 80)));
  const maxPasses = Math.max(1, Math.min(8, Math.round(opts.maxPasses ?? 3)));
  /** 每隻、每位置的候選符文（依快速貢獻排序） */
  const candidates = new Map<string, Rune[]>();
  for (const e of improve) {
    const base = baseStats(e.monster, e.unit.stars, e.unit.level);
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const list = [...(runesBySlot.get(slot) ?? [])].sort(
        (a, b) => runeContribution(b, base) - runeContribution(a, base),
      );
      candidates.set(`${e.unit.id}:${slot}`, list.slice(0, candidateLimit));
    }
  }

  const setPower = (e: Entry) => {
    e.stats = statsForRunes(
      baseStats(e.monster, e.unit.stars, e.unit.level),
      e.runes,
      opts.bonus,
      false,
      true,
      e.artifacts,
    );
    e.power = worldBossPower(e.stats);
  };

  for (let pass = 0; pass < maxPasses; pass++) {
    let improved = false;
    for (const e of [...improve].sort((a, b) => a.power - b.power)) {
      for (const slot of [1, 2, 3, 4, 5, 6]) {
        const current = e.runes.find((r) => r.slot === slot) ?? null;
        let best: Rune | null = null;
        let bestPower = e.power;
        for (const rune of candidates.get(`${e.unit.id}:${slot}`) ?? []) {
          if (rune.id === current?.id) continue;
          if (usedRunes.has(rune.id)) continue;
          const trial = e.runes.filter((r) => r.slot !== slot);
          trial.push(rune);
          const stats = statsForRunes(
            baseStats(e.monster, e.unit.stars, e.unit.level),
            trial,
            opts.bonus,
            false,
            true,
            e.artifacts,
          );
          const power = worldBossPower(stats);
          if (power > bestPower + 1e-6) {
            bestPower = power;
            best = rune;
          }
        }
        if (!best) continue;
        if (current) usedRunes.delete(current.id);
        usedRunes.add(best.id);
        e.runes = e.runes.filter((r) => r.slot !== slot);
        e.runes.push(best);
        e.runes.sort((a, b) => a.slot - b.slot);
        e.power = bestPower;
        improved = true;
      }

      if (opts.allowArtifacts) {
        const style = e.monster.arch ? ARCH_STYLE[e.monster.arch] ?? 0 : 0;
        for (let round = 0; round < 2; round++) {
          let applied = false;
          for (const type of [1, 2] as const) {
            let best: Artifact | null = null;
            let bestPower = e.power;
            for (const art of availableArtifacts) {
              if (art.type !== type) continue;
              if (usedArtifacts.has(art.id) && !e.artifacts.some((a) => a.id === art.id)) continue;
              if (type === 1 && !(art.attr === e.monster.el || art.attr === 98)) continue;
              if (type === 2 && !(art.style === style || art.style === 98)) continue;
              const trial = e.artifacts.filter((a) => a.type !== type);
              trial.push(art);
              const stats = statsForRunes(
                baseStats(e.monster, e.unit.stars, e.unit.level),
                e.runes,
                opts.bonus,
                false,
                true,
                trial,
              );
              const power = worldBossPower(stats);
              if (power > bestPower + 1e-6) {
                bestPower = power;
                best = art;
              }
            }
            if (!best) continue;
            for (const a of e.artifacts.filter((a) => a.type === type)) usedArtifacts.delete(a.id);
            usedArtifacts.add(best.id);
            e.artifacts = e.artifacts.filter((a) => a.type !== type);
            e.artifacts.push(best);
            e.power = bestPower;
            applied = true;
            improved = true;
          }
          if (!applied) break;
        }
      }
      setPower(e);
    }
    if (!improved) break;
  }

  const upgrades: WbUnitUpgrade[] = improve.map((e) => {
    const before = beforeById.get(e.unit.id) ?? e.power;
    const oldRunes = beforeRunes.get(e.unit.id) ?? [];
    const oldArts = beforeArtifacts.get(e.unit.id) ?? [];
    const runeChanges: WbRuneChange[] = [];
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const a = oldRunes.find((r) => r.slot === slot);
      const b = e.runes.find((r) => r.slot === slot);
      if ((a?.id ?? 0) !== (b?.id ?? 0)) runeChanges.push({ slot, from: a, to: b });
    }
    const artifactChanges: WbArtifactChange[] = [];
    for (const type of [1, 2] as const) {
      const a = oldArts.find((x) => x.type === type);
      const b = e.artifacts.find((x) => x.type === type);
      if ((a?.id ?? 0) !== (b?.id ?? 0)) artifactChanges.push({ type, from: a, to: b });
    }
    return {
      unit: e.unit,
      monster: e.monster,
      beforePower: before,
      afterPower: e.power,
      beforeStats: statsForRunes(
        baseStats(e.monster, e.unit.stars, e.unit.level),
        oldRunes,
        opts.bonus,
        false,
        true,
        oldArts,
      ),
      afterStats: e.stats,
      beforeRunes: oldRunes,
      afterRunes: [...e.runes],
      beforeArtifacts: oldArts,
      afterArtifacts: [...e.artifacts],
      runeChanges,
      artifactChanges,
    };
  });

  const totalBefore = entries.reduce((s, e) => s + (beforeById.get(e.unit.id) ?? e.power), 0);
  const totalAfter = entries.reduce((s, e) => s + e.power, 0);
  const improveBefore = upgrades.reduce((s, u) => s + u.beforePower, 0);
  const improveAfter = upgrades.reduce((s, u) => s + u.afterPower, 0);
  const finalImproveRunes = upgrades.flatMap((u) => u.afterRunes.map((r) => r.id));
  const finalImproveArts = upgrades.flatMap((u) => u.afterArtifacts.map((a) => a.id));

  return {
    locked: locked.map((e) => ({ unit: e.unit, monster: e.monster, power: e.power })),
    upgrades: upgrades.sort((a, b) => b.afterPower - b.beforePower - (a.afterPower - a.beforePower)),
    totalBefore,
    totalAfter,
    improveBefore,
    improveAfter,
    dailyGain: (improveAfter - improveBefore) * WB_DAILY_PER_POWER,
    perBattleGain: (improveAfter - improveBefore) * WB_DAMAGE_PER_POWER,
    usedLockedRunes: finalImproveRunes.filter((id) => lockedRunes.has(id)).length,
    usedLockedArtifacts: finalImproveArts.filter((id) => lockedArtifacts.has(id)).length,
    runeSwaps: upgrades.reduce((s, u) => s + u.runeChanges.length, 0),
  };
}

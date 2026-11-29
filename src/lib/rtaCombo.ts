/**
 * RTA Deck 多重組合配符引擎。
 *
 * 與 rtaDeckPlan（逐隻配、配到就鎖住）不同，這裡會：
 *   1. 每隻魔靈先各自產生多組候選配裝（焦點屬性 + 優先次序）。
 *   2. 以 Beam Search 聯合挑選，確保同一顆符文不會分給兩隻魔靈。
 *   3. 套用 RTA 的速度順序與速度差（至少差 N 速 / 剛好差 N 速）。
 *   4. 回傳多組可行的「整組組合」，讓 UI 用表格列出（一頁 20 組）。
 *
 * 焦點優先次序的用途：
 *   - 每隻魔靈的每個位置只留下最符合焦點的 15 顆符文（optimizer 內建）。
 *   - 同時配多隻時，priority 1 的魔靈先挑，搶同一顆符文時會優先給它。
 *
 * 模組是純函式，可在 Web Worker 與 Node 測試中執行。
 */
import type { StatKey } from "./constants";
import { ARTIFACT_MAIN } from "./artifacts";
import {
  normalizeFocus,
  optimize,
  scoreOf,
  type OptObjective,
  type TopBuild,
} from "./optimizer";
import { roleObjective } from "./teamOptimizer";
import { effectiveSetCounts, statsForRunes } from "./stats";
import type { BonusConfig, Rune } from "./types";
import { deckSlotSets, type RtaDeckPlanMember, type RtaDeckPlanProgress, type RtaDeckPlanResult } from "./rtaDeckPlan";

export interface RtaComboRequest {
  members: RtaDeckPlanMember[];
  runes: Rune[];
  bonus: BonusConfig;
  /** 速度隊長技 %（成員沒指定時使用） */
  leaderPct: number;
  /** 速度差模式：至少 / 剛好 */
  gapMode: "at-least" | "exact";
  /** 每個位置的候選符文數（6–15） */
  pool: number;
  /** 每隻魔靈保留幾組候選配裝 */
  topK: number;
  /** 最多回傳幾組組合（表格分頁用） */
  maxPlans: number;
  /** 每次搜尋的節點上限 */
  maxNodes: number;
  excludeRunes: number[];
  lockedRunes: number[];
}

export interface RtaComboGap {
  slotId: string;
  label: string;
  actual: number;
  expected: number;
  ok: boolean;
}

export interface RtaComboPlan {
  /** 1 = 表格第一列 */
  index: number;
  members: RtaDeckPlanResult[];
  /** 加權總分（每隻相對自己最佳組合的百分比 × 權重） */
  score: number;
  /** 平均焦點契合度 0~100 */
  focusFit: number;
  /** 平均符文效率 */
  totalEff: number;
  /** 速度順序的實際差距 */
  gaps: RtaComboGap[];
  /** 全部速度差都符合設定 */
  gapsOk: boolean;
  notes: string[];
}

export type RtaComboOutcome =
  | {
      ok: true;
      plans: RtaComboPlan[];
      nodes: number;
      truncated: boolean;
      ms: number;
      /** 每隻魔靈的候選配裝數（診斷用） */
      candidates: number[];
      notes: string[];
    }
  | { ok: false; error: string; slotId?: string; label?: string };

/** 找不到原本條件時的放寬順序（與逐隻配符相同） */
const LADDER: { useMains: boolean; relaxSub: boolean; noSets: boolean; note: string | null }[] = [
  { useMains: true, relaxSub: false, noSets: false, note: null },
  { useMains: false, relaxSub: false, noSets: false, note: "不限主屬性" },
  { useMains: false, relaxSub: true, noSets: false, note: "不限主屬性、允許破套" },
  { useMains: false, relaxSub: true, noSets: true, note: "不限套裝與主屬性" },
];

/** 速度分層的間距：讓後面的魔靈有不同速度層可挑 */
const SPEED_BAND_STEP = 8;
const SPEED_BANDS = 6;

const STAT_LABEL: Partial<Record<StatKey, string>> = {
  hp: "體力",
  atk: "攻擊",
  def: "防禦",
  spd: "速度",
  cr: "暴率",
  cd: "暴傷",
  res: "抵抗",
  acc: "命中",
};

/** 失敗訊息用：這隻目前設定的數值下限 */
function minHintOf(member: RtaDeckPlanMember): string {
  const parts = Object.entries(member.min ?? {})
    .filter(([, v]) => typeof v === "number" && v > 0)
    .map(([k, v]) => `${STAT_LABEL[k as StatKey] ?? k} ${v}`);
  return parts.length > 0 ? `目前的下限：${parts.join("、")}；` : "";
}

interface SearchResult {
  builds: TopBuild[];
  nodes: number;
  truncated: boolean;
  /** 這一輪有放寬條件的話，說明放寬了什麼 */
  note: string | null;
}

function objectiveOfMember(member: RtaDeckPlanMember): OptObjective {
  if (member.objective) return member.objective;
  if (member.role === "free") return "eff";
  return roleObjective(member.role);
}

function artifactFlatOf(member: RtaDeckPlanMember): { hp: number; atk: number; def: number } | undefined {
  const flat = { hp: 0, atk: 0, def: 0 };
  for (const art of member.seedArtifacts ?? []) {
    const key = ARTIFACT_MAIN[art.main.t]?.key;
    if (key) flat[key] += art.main.v;
  }
  return flat.hp || flat.atk || flat.def ? flat : undefined;
}

/** 目前 RTA 配裝是否可直接沿用（搜尋找不到時的最後後備） */
function seedResultOf(
  req: RtaComboRequest,
  member: RtaDeckPlanMember,
  min: Partial<Record<StatKey, number>>,
  max: Partial<Record<StatKey, number>>,
  used: Set<number>,
  battleMinSpd?: number,
  battleMaxSpd?: number,
): RtaDeckPlanResult | null {
  const ids = member.seedRunes ?? [];
  if (ids.length !== 6) return null;
  const byId = new Map(req.runes.map((r) => [r.id, r]));
  const list = ids.map((id) => byId.get(id)).filter((r): r is Rune => !!r);
  if (list.length !== 6) return null;
  if (new Set(list.map((r) => r.slot)).size !== 6) return null;
  for (const r of list) if (used.has(r.id)) return null;
  const sets = (member.sets ?? []).filter((s) => s.set > 0 && s.count > 0);
  if (sets.length > 0) {
    const counts: Record<number, number> = {};
    for (const r of list) counts[r.set] = (counts[r.set] ?? 0) + 1;
    const eff = effectiveSetCounts(counts);
    if (sets.some((s) => (eff[s.set] ?? 0) < s.count)) return null;
  }
  for (const [slot, allowed] of Object.entries(member.mains ?? {})) {
    if (!allowed || allowed.length === 0) continue;
    const rune = list.find((r) => r.slot === Number(slot));
    if (!rune || !allowed.includes(rune.main.t)) return null;
  }
  const bonus = { ...req.bonus, leadSpd: member.leaderPct ?? req.leaderPct, useGuild: false, grind: true };
  const artifacts = member.seedArtifacts ?? [];
  const stats = statsForRunes(member.base, list, bonus, true, false, artifacts);
  const battle = statsForRunes(member.base, list, bonus, true, true, artifacts);
  const panelValue = (k: StatKey) => (k === "spd" ? (stats.panelSpd ?? stats.spd) : stats[k]);
  for (const [k, v] of Object.entries(min) as [StatKey, number][]) if (panelValue(k) < v) return null;
  for (const [k, v] of Object.entries(max) as [StatKey, number][]) if (panelValue(k) > v) return null;
  if (battleMinSpd != null && battle.spd < battleMinSpd) return null;
  if (battleMaxSpd != null && battle.spd > battleMaxSpd) return null;
  const eff = list.reduce((sum, r) => sum + r.eff, 0) / 6;
  return {
    slotId: member.slotId,
    unitId: member.unitId,
    runeIds: list.map((r) => r.id),
    stats,
    ehp: stats.ehp,
    score: scoreOf(stats),
    eff,
    focusFit: 0,
    objective: objectiveOfMember(member),
    notes: [`${member.label}：搜尋不到更好的組合，沿用目前 RTA 配裝（已符合條件）。`],
  };
}

/** 為一隻魔靈搜尋多組候選；speed 覆寫用來產生不同速度層 */
function searchCandidates(
  req: RtaComboRequest,
  member: RtaDeckPlanMember,
  exclude: number[],
  topK: number,
  opts: { mains?: Partial<Record<number, number[]>>; relaxSub?: boolean; minSpd?: number; maxSpd?: number } = {},
): SearchResult {
  const min: Partial<Record<StatKey, number>> = { ...(member.min ?? {}) };
  const max: Partial<Record<StatKey, number>> = { ...(member.max ?? {}) };
  // 速度順序的差距是「戰鬥速度」（含隊長 / 建築），和面板下限分開處理
  const battleMinSpd = opts.minSpd != null ? Math.round(opts.minSpd) : undefined;
  const battleMaxSpd = opts.maxSpd != null ? Math.round(opts.maxSpd) : undefined;
  const objective = objectiveOfMember(member);
  const focus = normalizeFocus(member.focus);
  let nodes = 0;
  let truncated = false;
  let note: string | null = null;

  for (const [stepIndex, step] of LADDER.entries()) {
    // 使用者原本就沒有限制主屬性時，只需跳過「不限主屬性」那一階；
    // 後面放寬套裝的階仍要跑，否則會出現「配不出來」但其實換套裝就有的假失敗。
    if (!step.useMains && !Object.keys(member.mains ?? {}).length && !step.relaxSub && !step.noSets) continue;
    const useMains = opts.mains ?? (step.useMains ? member.mains : {});
    const res = optimize({
      base: member.base,
      runes: req.runes,
      required: step.noSets ? [] : member.sets,
      min,
      max,
      bonus: { ...req.bonus, leadSpd: member.leaderPct ?? req.leaderPct, useGuild: false, grind: true },
      pool: req.pool,
      allowEquipped: true,
      targetUnit: member.unitId,
      rta: true,
      maxNodes: req.maxNodes,
      mainAlternatives: useMains,
      // 明確指定「不限主屬性」時（速度分層），不要退回使用者原本的主屬性
      relaxSub: opts.relaxSub ?? step.relaxSub,
      intangible: false,
      excludeRunes: [...new Set([...req.excludeRunes, ...exclude])],
      lockedRunes: req.lockedRunes,
      topK: Math.max(1, Math.round(topK)),
      objective,
      focus,
      artifactFlat: artifactFlatOf(member),
      // RTA：速度 / 體力等下限都看面板數值；速度差只看戰鬥速度
      panelLimits: true,
      battleMinSpd,
      battleMaxSpd,
    });
    nodes += res.nodes;
    truncated = truncated || res.truncated;
    if (res.topBuilds && res.topBuilds.length > 0) {
      if (step.note) note = step.note;
      return { builds: res.topBuilds, nodes, truncated, note };
    }
    // 第一階找不到時，先確認目前 RTA 配裝是否本來就達標
    if (stepIndex === 0) {
      const seed = seedResultOf(req, member, min, max, new Set(req.excludeRunes), battleMinSpd, battleMaxSpd);
      if (seed) {
        return {
          builds: [
            {
              runeIds: seed.runeIds,
              stats: seed.stats,
              ehp: seed.ehp,
              objective: objective === "eff" ? seed.eff : 0,
              score: seed.score,
              eff: seed.eff,
              focusFit: 0,
            },
          ],
          nodes,
          truncated,
          note: null,
        };
      }
    }
  }
  return { builds: [], nodes, truncated, note };
}

function dedupeBuilds(list: TopBuild[]): TopBuild[] {
  const seen = new Set<string>();
  const out: TopBuild[] = [];
  for (const b of list) {
    const key = b.runeIds.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(b);
  }
  return out;
}


export function planRtaCombos(
  req: RtaComboRequest,
  onProgress?: (p: RtaDeckPlanProgress) => void,
): RtaComboOutcome {
  const t0 = Date.now();
  const members = req.members;
  if (members.length === 0) return { ok: false, error: "請先新增配裝格並選擇魔靈" };

  const maxPlans = Math.max(1, Math.min(200, Math.round(req.maxPlans || 60)));
  const topK = Math.max(4, Math.min(120, Math.round(req.topK || 24)));
  /** 候選數至少要夠表格顯示：1 隻時等於組合數，多隻時約一半 */
  const searchTopK = Math.min(
    120,
    Math.max(topK, req.members.length === 1 ? maxPlans : Math.ceil(maxPlans / 2)),
  );
  const notes: string[] = [];
  let nodes = 0;
  let truncated = false;

  /** 速度順序（chain）的成員依順序排前面，其餘接在後面 */
  const chain = members.filter((m) => m.speedChain);
  const loose = members.filter((m) => !m.speedChain);
  const ordered = [...chain, ...loose];

  /** 優先次序：1 = 最優先；0 = 排在已指定之後，依速度順序 / 權重 */
  const rankOf = new Map<string, number>();
  const priorityList = members
    .map((m, i) => ({ m, i }))
    .sort((a, b) => {
      const pa = a.m.priority && a.m.priority > 0 ? a.m.priority : Number.MAX_SAFE_INTEGER;
      const pb = b.m.priority && b.m.priority > 0 ? b.m.priority : Number.MAX_SAFE_INTEGER;
      return pa - pb || (b.m.weight || 1) - (a.m.weight || 1) || a.i - b.i;
    });
  priorityList.forEach(({ m }, rank) => rankOf.set(m.slotId, rank));

  // ── Stage A：每隻魔靈的候選配裝 ──
  const baseLists: TopBuild[][] = [];
  let done = 0;
  for (const member of ordered) {
    onProgress?.({ index: done, total: ordered.length, slotId: member.slotId, label: `${member.label}（候選）` });
    done++;
    const first = searchCandidates(req, member, [], searchTopK);
    nodes += first.nodes;
    truncated = truncated || first.truncated;
    if (first.note) notes.push(`${member.label}：找不到原本的條件，已改為${first.note}。`);
    if (first.builds.length === 0) {
      return {
        ok: false,
        slotId: member.slotId,
        label: member.label,
        error: `無法為「${member.label}」找到符合條件的配裝，即使不限套裝與主屬性也一樣。${minHintOf(member)}請放寬數值下限 / 速度差，或確認符文庫每個位置都有足夠符文。`,
      };
    }
    baseLists.push(first.builds);
  }

  // 速度分層：後面的成員需要比前一隻慢，最佳配裝通常都集中在最高速；
  // 額外產生幾個「速度上限」候選，Beam 才有不同速度層可挑。
  const bands = [...baseLists];
  const step = Math.max(SPEED_BAND_STEP, Math.round(Math.min(60, Math.max(1, ...chain.map((m) => m.gap || 0))) * 2));
  for (let i = 0; i < ordered.length; i++) {
    const member = ordered[i];
    if (!member.speedChain || chain.indexOf(member) === 0) continue;
    const ownMax = Math.max(...bands[i].map((b) => b.stats.spd));
    if (!Number.isFinite(ownMax)) continue;
    onProgress?.({ index: done, total: ordered.length, slotId: member.slotId, label: `${member.label}（速度層）` });
    done++;
    for (let b = 1; b <= SPEED_BANDS; b++) {
      const cap = ownMax - step * b;
      if (cap <= 0) break;
      const r = searchCandidates(req, member, [], Math.max(4, Math.round(searchTopK / 3)), { maxSpd: cap });
      nodes += r.nodes;
      truncated = truncated || r.truncated;
      if (r.builds.length > 0) bands[i] = dedupeBuilds([...bands[i], ...r.builds]);
    }
  }

  // 多樣性：排除其他魔靈最佳配裝用到的符文，產生「換一顆關鍵符文」的替代組合
  const bestRunes = baseLists.map((l) => new Set(l[0]?.runeIds ?? []));
  for (let i = 0; i < ordered.length; i++) {
    const extra = new Set<number>();
    for (let j = 0; j < ordered.length; j++) {
      if (j === i) continue;
      for (const id of bestRunes[j]) extra.add(id);
    }
    if (extra.size === 0) continue;
    onProgress?.({ index: done, total: ordered.length, slotId: ordered[i].slotId, label: `${ordered[i].label}（替代）` });
    done++;
    const r = searchCandidates(req, ordered[i], [...extra], Math.max(4, Math.round(searchTopK / 2)));
    nodes += r.nodes;
    truncated = truncated || r.truncated;
    if (r.builds.length > 0) bands[i] = dedupeBuilds([...bands[i], ...r.builds]);
  }

  const candidates = bands.map((l) => l.length);

  // ── 正規化：每隻除以自己的最佳目標分數 ──
  const memberObjective = (build: TopBuild, member: RtaDeckPlanMember): number => {
    const objective = objectiveOfMember(member);
    if (objective === "eff") return build.eff;
    return build.objective;
  };
  const bestRaw = bands.map((list, i) =>
    list.reduce((m, b) => Math.max(m, memberObjective(b, ordered[i])), 0),
  );

  interface Cand {
    memberIndex: number;
    build: TopBuild;
    value: number;
    norm: number;
    weight: number;
    contribution: number;
  }
  const cands: Cand[][] = bands.map((list, i) =>
    list.map((build) => {
      const value = memberObjective(build, ordered[i]);
      const norm = bestRaw[i] > 0 ? Math.max(0, Math.min(1, value / bestRaw[i])) : 0;
      const weight = Math.max(1, Math.min(10, ordered[i].weight || 1));
      return {
        memberIndex: i,
        build,
        value,
        norm,
        weight,
        contribution: norm * weight,
      };
    }),
  );

  interface State {
    picks: (Cand | null)[];
    used: Set<number>;
    total: number;
    eff: number;
    /** 依優先次序排列的個人最佳 %（字典序比較用） */
    keys: number[];
    /** chain 成員已配好的速度（依 chain 順序） */
    chainSpd: number[];
  }

  const rankIdx = (mi: number) => rankOf.get(ordered[mi].slotId) ?? mi;
  const cmpState = (a: State, b: State): number => {
    for (let k = 0; k < members.length; k++) {
      const d = a.keys[k] - b.keys[k];
      if (d !== 0) return d;
    }
    return a.total - b.total || a.eff - b.eff;
  };

  /** 這組配裝放進組合後，速度差是否符合（只看 chain） */
  const gapOf = (mi: number, spd: number, st: State): { ok: boolean; actual: number; expected: number } | null => {
    if (!ordered[mi].speedChain) return null;
    const pos = chain.indexOf(ordered[mi]);
    if (pos <= 0) return null;
    const prev = st.chainSpd[pos - 1];
    if (prev == null) return null;
    const expected = Math.max(0, Math.round(ordered[mi].gap || 0));
    const actual = prev - Math.round(spd);
    return { ok: req.gapMode === "exact" ? actual === expected : actual >= expected, actual, expected };
  };

  // ── Stage B：Beam Search ──
  const width = Math.max(48, Math.min(600, maxPlans * 4));
  const initial = (): State => ({
    picks: new Array<Cand | null>(ordered.length).fill(null),
    used: new Set(),
    total: 0,
    eff: 0,
    keys: new Array(members.length).fill(0),
    chainSpd: [],
  });

  const extend = (mi: number, from: State[], list: Cand[]): State[] => {
    const next: State[] = [];
    const isChain = ordered[mi].speedChain;
    const chainPos = isChain ? chain.indexOf(ordered[mi]) : -1;
    for (const st of from) {
      for (const c of list) {
        if (c.build.runeIds.some((id) => st.used.has(id))) continue;
        const gap = gapOf(mi, c.build.stats.spd, st);
        if (gap && !gap.ok) continue;
        const used = new Set(st.used);
        for (const id of c.build.runeIds) used.add(id);
        const picks = st.picks.slice();
        picks[mi] = c;
        const keys = st.keys.slice();
        keys[rankIdx(mi)] = c.norm;
        const chainSpd = isChain ? [...st.chainSpd] : st.chainSpd;
        if (isChain) chainSpd[chainPos] = Math.round(c.build.stats.spd);
        next.push({
          picks,
          used,
          keys,
          chainSpd,
          total: st.total + c.contribution,
          eff: st.eff + c.build.eff,
        });
      }
    }
    return next;
  };

  /** 最高優先的魔靈：用來產生「同一隻換不同配裝」的多組組合 */
  const anchorMi = ordered.reduce((best, member, i) => (rankIdx(i) < rankIdx(best) ? i : best), 0);

  /** 跑一次 Beam；anchor 有值時，最高優先魔靈固定使用那一組候選 */
  const runBeam = (anchor: Cand | null): { states: State[]; error?: string } => {
    let states: State[] = [initial()];
    for (let mi = 0; mi < ordered.length; mi++) {
      const member = ordered[mi];
      const list = anchor && mi === anchorMi ? [anchor] : cands[mi];
      onProgress?.({ index: done + mi, total: ordered.length * 2, slotId: member.slotId, label: `${member.label}（組合）` });
      let next = extend(mi, states, list);

      // 候選全部撞到已用符文時，重新搜尋「避開目前用掉的符文」補位
      for (let attempt = 0; next.length === 0 && attempt < 3; attempt++) {
        const baseState = states[0];
        if (!baseState) break;
        const r = searchCandidates(req, member, [...baseState.used], Math.max(8, searchTopK));
        nodes += r.nodes;
        truncated = truncated || r.truncated;
        const key0 = new Set(cands[mi].map((c) => c.build.runeIds.join(",")));
        const fresh = r.builds
          .map((build) => {
            const value = memberObjective(build, member);
            const norm = bestRaw[mi] > 0 ? Math.max(0, Math.min(1, value / bestRaw[mi])) : 0;
            const weight = Math.max(1, Math.min(10, member.weight || 1));
            return { memberIndex: mi, build, value, norm, weight, contribution: norm * weight };
          })
          .filter((c) => !c.build.runeIds.some((id) => baseState.used.has(id)) && !key0.has(c.build.runeIds.join(",")));
        if (fresh.length === 0) break;
        for (const c of fresh) cands[mi].push(c);
        next = extend(mi, states, anchor && mi === anchorMi ? [anchor] : cands[mi]);
      }

      if (next.length === 0) {
        const gapNote =
          member.speedChain && chain.indexOf(member) > 0
            ? `「${member.label}」需要和前一位差 ${member.gap} 速（${req.gapMode === "exact" ? "剛好" : "至少"}），目前找不到符合的候選。`
            : `「${member.label}」找不到不重複的可用符文。`;
        return { states: [], error: `${gapNote}${minHintOf(member)}請放寬速度差 / 數值下限、增加候選數，或先排除部分符文。` };
      }
      next.sort((a, b) => cmpState(b, a));
      states = next.slice(0, width);
    }
    return { states };
  };

  const primary = runBeam(null);
  if (primary.error) {
    return {
      ok: false,
      slotId: ordered[anchorMi]?.slotId,
      label: ordered[anchorMi]?.label,
      error: primary.error,
    };
  }

  // 以最高優先魔靈的不同候選為起點，各跑一次 Beam，讓表格能列出
  // 「同一隻換掉關鍵符文、其他隻跟著重配」的組合，而不是只有單一最佳解。
  const pool: State[] = [...primary.states];
  const anchorCandidates = ordered.length === 1
    ? []
    : cands[anchorMi]
        .slice()
        .sort((a, b) => b.norm - a.norm || b.value - a.value)
        .slice(0, ordered.length <= 5 ? 24 : 8);
  for (const anchor of anchorCandidates) {
    const run = runBeam(anchor);
    if (run.states.length > 0) pool.push(...run.states.slice(0, Math.max(4, Math.ceil(maxPlans / 4))));
  }

  // ── 產出組合：依最高優先魔靈的配裝分組，輪流取，確保每種配裝都看得到 ──
  const groups = new Map<string, State[]>();
  for (const st of pool) {
    const key = st.picks[anchorMi]?.build.runeIds.join(",") ?? "";
    const list = groups.get(key) ?? [];
    list.push(st);
    groups.set(key, list);
  }
  const orderedGroups = [...groups.values()];
  for (const list of orderedGroups) list.sort((a, b) => cmpState(b, a));
  orderedGroups.sort((a, b) => cmpState(b[0], a[0]));

  const seen = new Set<string>();
  const picked: State[] = [];
  for (let round = 0; picked.length < maxPlans; round++) {
    let added = false;
    for (const list of orderedGroups) {
      const st = list[round];
      if (!st) continue;
      added = true;
      const key = st.picks.map((p) => p?.build.runeIds.join(",") ?? "").join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(st);
      if (picked.length >= maxPlans) break;
    }
    if (!added) break;
  }
  picked.sort((a, b) => cmpState(b, a));

  const planOf = (st: State, index: number): RtaComboPlan => {
    const builds: RtaDeckPlanResult[] = [];
    const gaps: RtaComboGap[] = [];
    let fitSum = 0;
    let effSum = 0;
    const planNotes: string[] = [];
    for (let mi = 0; mi < ordered.length; mi++) {
      const member = ordered[mi];
      const c = st.picks[mi];
      if (!c) continue;
      const b = c.build;
      builds.push({
        slotId: member.slotId,
        unitId: member.unitId,
        runeIds: b.runeIds,
        stats: b.stats,
        ehp: b.ehp,
        score: b.score,
        eff: b.eff,
        focusFit: b.focusFit,
        objective: objectiveOfMember(member),
        notes: [],
      });
      fitSum += b.focusFit;
      effSum += b.eff;
      const gap = gapOf(mi, b.stats.spd, st);
      if (gap) {
        gaps.push({
          slotId: member.slotId,
          label: member.label,
          actual: gap.actual,
          expected: gap.expected,
          ok: gap.ok,
        });
        if (!gap.ok) planNotes.push(`${member.label}：實際差 ${gap.actual} 速（設定 ${gap.expected}）。`);
      }
    }
    return {
      index: index + 1,
      members: builds,
      score: Math.round(st.total * 10) / 10,
      focusFit: builds.length > 0 ? Math.round((fitSum / builds.length) * 10) / 10 : 0,
      totalEff: builds.length > 0 ? Math.round((effSum / builds.length) * 10) / 10 : 0,
      gaps,
      gapsOk: gaps.every((g) => g.ok),
      notes: planNotes,
    };
  };

  const plans = ordered.length === 1
    ? [...cands[0]]
        .sort((a, b) => b.norm - a.norm || b.value - a.value || b.build.eff - a.build.eff)
        .slice(0, maxPlans)
        .map<State>((c) => ({
          picks: [c],
          used: new Set(c.build.runeIds),
          keys: [c.norm],
          chainSpd: [Math.round(c.build.stats.spd)],
          total: c.contribution,
          eff: c.build.eff,
        }))
        .map(planOf)
    : picked.map(planOf);

  return {
    ok: true,
    plans,
    nodes,
    truncated,
    ms: Date.now() - t0,
    candidates,
    notes,
  };
}

/** 給 UI 用：把一組組合套回每個配裝格的結果 */
export function planToResults(plan: RtaComboPlan): Record<string, RtaDeckPlanResult> {
  const out: Record<string, RtaDeckPlanResult> = {};
  for (const m of plan.members) out[m.slotId] = m;
  return out;
}

export { deckSlotSets };

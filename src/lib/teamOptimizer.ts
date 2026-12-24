/**
 * 一鍵配隊引擎。
 *
 * 問題：從同一個符文庫替 3～5 隻魔靈各配 6 顆符文，且整隊符文不能重複。
 * 逐隻配符（貪心）會出現「先配的魔靈搶走關鍵符文、後面只能撿剩的」，
 * 因此這裡分成三個階段：
 *
 *   1. 候選生成：每隻魔靈各自產生 Top-K 組配裝（optimizer.ts 的 topK 模式）。
 *   2. 聯合挑選：Beam Search，在「符文不重複」的前提下挑出整隊總分最高的組合。
 *   3. 局部改良：逐隻替換成其他候選，把 Beam 少掉的分數補回來。
 *
 * 模組本身是純函式，可在 Web Worker / Node 測試中執行。
 */
import { SET_BY_ID, type StatKey } from "./constants";
import {
  normalizeFocus,
  normalizeRequiredSets,
  objectiveOf,
  optimize,
  type OptObjective,
  type OptRequest,
  type SkillObjective,
  type TopBuild,
} from "./optimizer";
import { effectiveSetCounts, type BaseStats } from "./stats";
import type { BonusConfig, FocusEntry, Rune, Stats } from "./types";

export type TeamRole = "speed" | "booster" | "dps" | "tank" | "support" | "free";

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  speed: "速隊長／一速",
  booster: "提條",
  dps: "打手",
  tank: "坦克",
  support: "輔助",
  free: "自由",
};

/** 預設目標：一速看速度、打手看期望傷害、坦克看 EHP、輔助看綜合，自由＝符文評分 */
export function roleObjective(role: TeamRole): Exclude<OptObjective, "eff"> {
  switch (role) {
    case "speed":
    case "booster":
      return "spd";
    case "dps":
      return "dps";
    case "tank":
      return "tank";
    case "free":
      return "score";
    default:
      return "support";
  }
}

export interface TeamMemberSpec {
  /** 帳號內的實際魔靈 id（同一隻魔靈可能有多份） */
  unitId: number;
  /** 魔靈 master id */
  master: number;
  /** 顯示名稱（錯誤訊息用） */
  label?: string;
  /** 星級 / 等級換算後的基礎值 */
  base: BaseStats;
  role: TeamRole;
  /** 隊伍評分權重 1–10 */
  weight: number;
  /** 需求套裝（4 件 + 2 件等） */
  sets: { set: number; count: number }[];
  /** 2 / 4 / 6 號主屬性 type id */
  mains: Partial<Record<number, number>>;
  /** 指定位置可接受的多個主屬性 type id（例如 4 號同時接受暴擊率或體力%） */
  mainAlternatives?: Partial<Record<number, number[]>>;
  /** 禁止放寬套裝與主屬性（找不到時直接當作不可行，不改用其他套裝／246） */
  strictSetup?: boolean;
  /** 只用指定套裝／主屬性／下限但達不到速度下限時，改用最高速度組合並回報最高速度 */
  speedShortfallFallback?: boolean;
  /** 數值下限（實戰數值；速度下限請直接給 min.spd） */
  min: Partial<Record<StatKey, number>>;
  /** 數值上限（實戰數值；速度上限請直接給 max.spd） */
  max?: Partial<Record<StatKey, number>>;
  /** 焦點屬性（影響候選符文挑選） */
  focus: FocusEntry[];
  /** 這隻固定使用的符文 id（每個位置最多一顆） */
  includeRunes?: number[];
  /** 隊長技給這隻魔靈的速度 %（由頁面依屬性 / 內容判斷） */
  leadSpd: number;
  /** 覆寫搜尋目標；省略時依角色決定 */
  objective?: OptObjective;
  /** 指定技能傷害為搜尋目標（會覆寫 objective） */
  skillObjective?: SkillObjective;
  /**
   * 優先順序：1 = 最優先。設定後改用「字典序」最大化：
   * 先讓第 1 優先的魔靈拿到最高分，再在相同分數下最大化第 2 優先，依此類推。
   * 0 / 未設定 = 不指定（排在已指定之後，依權重決定）。
   */
  priority?: number;
  /**
   * 攻擊順序（1 = 最先出手）。同一隊內會要求速度依順序嚴格遞減，
   * 讓配出來的結果真的照指定的順序出手；不同隊之間互不影響。
   */
  order?: number;
}

export interface TeamRequest {
  members: TeamMemberSpec[];
  runes: Rune[];
  bonus: BonusConfig;
  rta: boolean;
  /** 每個位置候選符文上限（6–15，建議 10–12） */
  pool: number;
  /** 每隻魔靈保留幾組候選配裝 */
  topK: number;
  /** Beam 寬度 */
  beamWidth: number;
  allowEquipped: boolean;
  relaxSub: boolean;
  intangible: boolean;
  excludeRunes: number[];
  lockedRunes: number[];
  /** 每次搜尋的節點上限 */
  maxNodesPerSearch?: number;
  /** 是否做第二輪多樣性候選（預設 true） */
  diversify?: boolean;
  /** 回傳幾組替代隊伍（預設 3） */
  alternatives?: number;
  /**
   * 每隊幾隻（用來判斷攻擊順序要在哪些成員之間比較）。
   * 省略時視為全部成員同一隊。
   */
  teamSize?: number;
}

export interface TeamBuild {
  unitId: number;
  master: number;
  role: TeamRole;
  runeIds: number[];
  /** 面板數值（速度已含圖騰 / 隊長 / Buff） */
  stats: Stats;
  /** 實戰 EHP（含一般召喚師技能，不含公會） */
  ehp: number;
  sets: Record<number, number>;
  /** 這組配裝的原始目標分數 */
  score: number;
  /** 相對「這隻魔靈的個人最佳」的百分比（0–1） */
  norm: number;
  weight: number;
  /** weight × norm */
  contribution: number;
  eff: number;
  focusFit: number;
  /** 這隻魔靈使用的搜尋目標 */
  objective: OptObjective;
  /** 優先順序（1 = 最優先；0 = 未指定） */
  priority: number;
  /** 攻擊順序（1 = 最先出手） */
  order: number;
  /** 技能傷害目標時顯示用 */
  skillName?: string;
}

export interface SpeedShortfall {
  unitId: number;
  label?: string;
  /** 在指定套裝／主屬性／其他下限下可達到的最高面板速度 */
  maxPanelSpd: number;
  /** 對應的戰鬥速度 */
  maxBattleSpd: number;
  /** 原本要求的戰鬥速度下限 */
  requiredBattleSpd: number;
}

export interface TeamPlan {
  members: TeamBuild[];
  /** 指定套裝／主屬性不變，但速度達不到下限而成績以最高速度組合計算的成員 */
  speedShortfall?: SpeedShortfall[];
  teamScore: number;
  /** 平均符文效率 */
  totalEff: number;
  /** 所有候選搜尋的節點總數 */
  nodes: number;
  searchMs: number;
  truncated: boolean;
  alternatives: TeamPlan[];
  /** 每隻魔靈的候選數（診斷用） */
  candidates: number[];
  /** 因符文庫不足而自動放寬條件時的說明 */
  notes: string[];
}

export interface TeamProgress {
  stage: "candidates" | "search" | "refine";
  /** 目前處理到第幾隻（0-based） */
  member: number;
  total: number;
}

export type TeamOutcome =
  | { ok: true; plan: TeamPlan }
  | { ok: false; error: string; unitId?: number };

interface Candidate {
  member: number;
  unitId: number;
  runeIds: number[];
  stats: Stats;
  ehp: number;
  value: number;
  score: number;
  eff: number;
  fit: number;
  weight: number;
  norm: number;
  contribution: number;
  sets: Record<number, number>;
}

interface SearchResult {
  builds: TopBuild[];
  nodes: number;
  truncated: boolean;
}

interface State {
  picks: (Candidate | null)[];
  used: Set<number>;
  total: number;
  eff: number;
  spd: number;
  /** 依優先順序排列的個人最佳 %（字典序比較用） */
  keys: number[];
}

/** 把候選配裝的符文 id 轉成套裝件數（含無形補套裝） */export function teamSetsOf(
  runeIds: number[],
  runeById: Map<number, Rune>,
  required: { set: number; count: number }[],
  intangible: boolean,
): Record<number, number> {
  const sets: Record<number, number> = {};
  for (const id of runeIds) {
    const r = runeById.get(id);
    if (r) sets[r.set] = (sets[r.set] ?? 0) + 1;
  }
  return effectiveSetCounts(sets, intangible ? normalizeRequiredSets(required) : []);
}

interface SearchOverride {
  /** 覆寫套裝需求（空陣列 = 完全不限套裝） */
  sets?: { set: number; count: number }[];
  /** 覆寫 2 / 4 / 6 號主屬性（空物件 = 不限） */
  mains?: Partial<Record<number, number>>;
  /** 覆寫「允許破套」 */
  relaxSub?: boolean;
  /** 額外的戰鬥速度下限（攻擊順序用） */
  minSpd?: number;
  /** 額外的戰鬥速度上限（攻擊順序用） */
  maxSpd?: number;
  /** 覆寫每格候選符文數（找不到時加大候選池重試） */
  pool?: number;
  /** 覆寫搜尋目標（最高速度探測用） */
  objective?: OptObjective;
  /** 暫時移除速度下限（只用於速度不足時的最高速度探測） */
  ignoreMinSpd?: boolean;
}

function searchOnce(
  req: TeamRequest,
  spec: TeamMemberSpec,
  excludeExtra: number[],
  k: number,
  over: SearchOverride = {},
): SearchResult {
  const objective: OptObjective =
    over.objective ?? (spec.skillObjective ? "skill" : (spec.objective ?? roleObjective(spec.role)));
  const sets = over.sets ?? spec.sets;
  // 攻擊順序的速度限制：下限沿用使用者設定，上限只在需要壓速度時加上
  const min = { ...spec.min };
  if (over.ignoreMinSpd) delete min.spd;
  if (over.minSpd != null) min.spd = Math.max(min.spd ?? 0, over.minSpd);
  const max: Partial<Record<StatKey, number>> = { ...spec.max };
  if (over.maxSpd != null) {
    max.spd = max.spd == null ? over.maxSpd : Math.min(max.spd, over.maxSpd);
  }
  const optReq: OptRequest = {
    base: spec.base,
    runes: req.runes,
    required: sets.filter((s) => s.set > 0 && s.count > 0),
    min,
    max,
    // 隊伍模式固定不含公會技能；速度隊長技由 spec.leadSpd 逐隻帶入
    bonus: { ...req.bonus, leadSpd: spec.leadSpd, useGuild: false, grind: true },
    pool: over.pool ?? req.pool,
    allowEquipped: req.allowEquipped,
    targetUnit: spec.unitId,
    rta: req.rta,
    maxNodes: req.maxNodesPerSearch ?? 4_000_000,
    mainFilters: over.mains ?? spec.mains,
    mainAlternatives: over.mains ? {} : (spec.mainAlternatives ?? {}),
    relaxSub: over.relaxSub ?? req.relaxSub,
    intangible: req.intangible,
    focus: normalizeFocus(spec.focus),
    excludeRunes: [...new Set([...req.excludeRunes, ...excludeExtra])],
    includeRunes: spec.includeRunes ?? [],
    lockedRunes: req.lockedRunes,
    topK: Math.max(1, Math.round(k)),
    objective,
    skillObjective: over.objective ? undefined : spec.skillObjective,
  };
  const res = optimize(optReq);
  return {
    builds: res.topBuilds ?? [],
    nodes: res.nodes,
    truncated: res.truncated,
  };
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

/** 取每隻魔靈 top 5 組用到的符文，用來判斷「大家都在搶」的符文 */
function contendedRunes(lists: TopBuild[][], member: number): number[] {
  const usage = new Map<number, Set<number>>();
  lists.forEach((list, i) => {
    for (const b of list.slice(0, 5)) {
      for (const id of b.runeIds) {
        if (!usage.has(id)) usage.set(id, new Set());
        usage.get(id)!.add(i);
      }
    }
  });
  const own = new Set<number>();
  for (const b of lists[member].slice(0, 5)) for (const id of b.runeIds) own.add(id);
  return [...own]
    .filter((id) => (usage.get(id)?.size ?? 0) >= 2)
    .sort((a, b) => (usage.get(b)?.size ?? 0) - (usage.get(a)?.size ?? 0))
    .slice(0, 2);
}

function toCandidate(
  b: TopBuild,
  member: number,
  spec: TeamMemberSpec,
  runeById: Map<number, Rune>,
  required: { set: number; count: number }[],
  intangible: boolean,
): Candidate {
  return {
    member,
    unitId: spec.unitId,
    runeIds: b.runeIds,
    stats: b.stats,
    ehp: b.ehp,
    value: b.objective,
    score: b.score,
    eff: b.eff,
    fit: b.focusFit,
    weight: Math.max(1, Math.min(10, spec.weight || 1)),
    norm: 1,
    contribution: 0,
    sets: teamSetsOf(b.runeIds, runeById, required, intangible),
  };
}

/** Beam Search + 局部改良 */
export function optimizeTeam(
  req: TeamRequest,
  onProgress?: (p: TeamProgress) => void,
): TeamOutcome {
  const t0 = Date.now();
  const members = req.members;
  const n = members.length;
  if (n < 1) return { ok: false, error: "請至少選擇 1 隻魔靈" };
  if (n > 15) return { ok: false, error: "一次最多 15 隻魔靈（3 隊 × 5 人）" };

  const runeById = new Map(req.runes.map((r) => [r.id, r]));
  const topK = Math.max(4, Math.min(300, Math.round(req.topK || 60)));
  const diversify = req.diversify !== false;
  const firstK = diversify ? Math.max(4, Math.round(topK * 0.6)) : topK;

  // ── 優先順序（字典序）──
  // 有設定 priority（>0）時，先最大化第 1 優先魔靈的個人最佳 %，
  // 分數相同時再最大化第 2 優先，依此類推；最後才比加權總分。
  const priorityMode = members.some((m) => (m.priority ?? 0) > 0);
  const rankOf = new Array<number>(n).fill(0);
  if (priorityMode) {
    const byPriority = members
      .map((_, i) => i)
      .sort((a, b) => {
        const pa = members[a].priority ?? 0;
        const pb = members[b].priority ?? 0;
        const ra = pa > 0 ? pa : Number.MAX_SAFE_INTEGER;
        const rb = pb > 0 ? pb : Number.MAX_SAFE_INTEGER;
        return ra - rb || (members[b].weight || 1) - (members[a].weight || 1) || a - b;
      });
    byPriority.forEach((mi, rank) => { rankOf[mi] = rank; });
  }
  const cmpState = (a: State, b: State): number => {
    if (priorityMode) {
      for (let k = 0; k < n; k++) {
        const d = a.keys[k] - b.keys[k];
        if (d !== 0) return d;
      }
    }
    return a.total - b.total || a.eff - b.eff || a.spd - b.spd;
  };

  // ── 攻擊順序 ──
  // 同一隊內 order 1 要最快、order 2 次之（嚴格遞減），避免配出來的速度
  // 和設定的出手順序相反；不同隊之間互不影響。全部 order 相同時不啟用。
  const teamSize = Math.max(1, Math.min(n, Math.round(req.teamSize ?? n)));
  const teamOf = (i: number) => Math.floor(i / teamSize);
  const orderOf = (i: number) => {
    const o = Math.round(members[i].order ?? 1);
    return o > 0 ? o : 1;
  };
  const orderMode = (() => {
    const seen = new Map<number, Set<number>>();
    for (let i = 0; i < n; i++) {
      const t = teamOf(i);
      const s = seen.get(t) ?? new Set<number>();
      s.add(orderOf(i));
      seen.set(t, s);
    }
    return [...seen.values()].some((s) => s.size > 1);
  })();

  /** 這組配裝放進 picks[mi] 後，是否仍符合攻擊順序 */
  const fitsOrder = (picks: (Candidate | null)[], mi: number, c: Candidate): boolean => {
    if (!orderMode) return true;
    const t = teamOf(mi);
    const oi = orderOf(mi);
    for (let j = 0; j < n; j++) {
      if (j === mi || teamOf(j) !== t) continue;
      const p = picks[j];
      if (!p) continue;
      const oj = orderOf(j);
      if (oj === oi) continue;
      // 前面的魔靈一定要比後面快，配出來的速度順序才會和設定一致
      if (oi < oj) {
        if (c.stats.spd <= p.stats.spd) return false;
      } else if (p.stats.spd <= c.stats.spd) {
        return false;
      }
    }
    return true;
  };

  // ── Stage A：每隻魔靈的候選配裝 ──
  const firstLists: TopBuild[][] = [];
  /** 每隻魔靈最後停在放寬階梯的第幾階（第二輪、補位都要沿用） */
  const overrideIdx: number[] = [];
  /** 顯示用：哪些魔靈因為符文庫不足而放寬了條件 */
  const notes: string[] = [];
  /** 指定套裝／主屬性不變但速度不足、改用最高速度組合的成員 */
  const speedShortfall: SpeedShortfall[] = [];
  let nodes = 0;
  let truncated = false;
  /** 這一輪有幾組候選因為攻擊順序被排除（用來判斷失敗原因） */
  let orderRejected = 0;

  // 找不到符合條件的配裝時，依序放寬「主屬性 → 破套 → 套裝」，
  // 至少讓整隊能配出來，並在結果頁說明放寬了什麼。
  const ladder: { over: SearchOverride; note: string | null }[] = [
    { over: {}, note: null },
    { over: { mains: {} }, note: "不限主屬性" },
    { over: { mains: {}, relaxSub: true }, note: "不限主屬性、允許破套" },
    { over: { mains: {}, sets: [], relaxSub: true }, note: "不限套裝與主屬性" },
  ];

  /** 找不到時逐步加大每格候選符文數（最多 15 顆），增加湊齊套裝＋數值要求的機會 */
  const boostedPools = (base: number): number[] => {
    const out: number[] = [];
    let next = Math.min(15, base + 4);
    while (next > base && next <= 15) {
      out.push(next);
      if (next >= 15) break;
      next = Math.min(15, next + 2);
    }
    return out;
  };

  /** 從指定階梯開始往下試，直到找到候選為止（maxIdx 可限制最多放寬到哪一階） */
  const runLadder = (i: number, exclude: number[], k: number, startAt = 0, extra: SearchOverride = {}, maxIdx = ladder.length - 1) => {
    // strictSetup：永不放寬主屬性／套裝，只嘗試第 0 階
    const allowedMax = members[i].strictSetup ? 0 : maxIdx;
    const ceiling = Math.max(0, Math.min(ladder.length - 1, allowedMax));
    let idx = Math.max(0, Math.min(ceiling, startAt));
    const tryLevel = (level: number) => {
      const over = { ...ladder[level].over, ...extra };
      let r = searchOnce(req, members[i], exclude, k, over);
      nodes += r.nodes;
      truncated = truncated || r.truncated;
      // 指定套裝（第 0／1 階）找不到時，先別急著放寬條件，加大候選池再試一次
      if (r.builds.length === 0 && level <= 1) {
        for (const pool of boostedPools(req.pool)) {
          const r2 = searchOnce(req, members[i], exclude, k, { ...over, pool });
          nodes += r2.nodes;
          truncated = truncated || r2.truncated;
          if (r2.builds.length > 0) {
            r = r2;
            break;
          }
        }
      }
      return r;
    };
    let r = tryLevel(idx);
    while (r.builds.length === 0 && idx < ceiling) {
      idx++;
      r = tryLevel(idx);
    }
    return { r, idx };
  };

  /** 依已選好的隊友，算出這隻在攻擊順序下的允許速度範圍 */
  const orderBounds = (mi: number, st: State): SearchOverride => {
    if (!orderMode) return {};
    const t = teamOf(mi);
    const oi = orderOf(mi);
    let minSpd: number | undefined;
    let maxSpd: number | undefined;
    for (let j = 0; j < n; j++) {
      if (j === mi || teamOf(j) !== t) continue;
      const p = st.picks[j];
      if (!p) continue;
      const oj = orderOf(j);
      if (oj === oi) continue;
      if (oi < oj) {
        // mi 比較快：速度下限是 j 的速度 + 1
        const v = p.stats.spd + 1;
        minSpd = minSpd == null ? v : Math.max(minSpd, v);
      } else {
        // mi 比較慢：速度上限是 j 的速度 - 1
        const v = p.stats.spd - 1;
        maxSpd = maxSpd == null ? v : Math.min(maxSpd, v);
      }
    }
    return { minSpd, maxSpd };
  };

  for (let i = 0; i < n; i++) {
    onProgress?.({ stage: "candidates", member: i, total: n });
    let { r, idx } = runLadder(i, [], firstK);
    // 指定套裝／246／暴率等下限都保留，只是速度下限達不到：
    // 不改套裝或主屬性，改用同一批條件下「最高速度」的組合，並記下最高速度供神器速度強化計算。
    if (members[i].strictSetup && members[i].speedShortfallFallback && r.builds.length === 0) {
      const probe = runLadder(i, [], firstK, 0, { objective: "spd", ignoreMinSpd: true }, 0);
      if (probe.r.builds.length > 0) {
        r = probe.r;
        idx = 0;
        const maxPanelSpd = Math.max(...r.builds.map((b) => b.stats.panelSpd ?? b.stats.spd));
        const maxBattleSpd = Math.max(...r.builds.map((b) => b.stats.spd));
        speedShortfall.push({
          unitId: members[i].unitId,
          label: members[i].label,
          maxPanelSpd,
          maxBattleSpd,
          requiredBattleSpd: members[i].min.spd ?? 0,
        });
      }
    }
    overrideIdx.push(idx);
    firstLists.push(r.builds);
    if (idx > 0 && r.builds.length > 0) {
      const wanted = members[i].sets.filter((s) => s.set > 0 && s.count > 0);
      const wantedText = wanted
        .map((s) => `${SET_BY_ID[s.set]?.name ?? `套裝${s.set}`}×${s.count}`)
        .join("＋") || "原本的套裝";
      const four = wanted.find((s) => s.count >= 4);
      const relaxedText =
        idx === 1
          ? "已放寬為不限主屬性（套裝仍維持原設定）"
          : idx === 2
            ? four
              ? `已放寬主屬性，且 2 件套允許破套：仍要求 ${SET_BY_ID[four.set]?.name ?? `套裝${four.set}`}×${four.count}，但另外 2 件可以是任何套裝（不一定是原指定的 2 件套）`
              : "已放寬為不限套裝與主屬性"
            : "已放寬為不限套裝與主屬性（結果可能使用雜套）";
      notes.push(
        `${members[i].label ?? `魔靈 ${i + 1}`}：找不到同時符合「${wantedText}」＋指定主屬性＋速度／數值要求的配裝（也可能與全域排除／鎖定符文有關），${relaxedText}。`,
      );
    }
    if (r.builds.length === 0) {
      return {
        ok: false,
        error: `無法為「${members[i].label ?? `魔靈 ${i + 1}`}」找到符合條件的配裝，即使不限套裝與主屬性也一樣。請檢查 Tick / 數值下限、排除與鎖定符文，或確認符文庫每個位置都有足夠符文。`,
        unitId: members[i].unitId,
      };
    }
  }

  /**
   * 每隻魔靈的「嚴格套裝上限」：
   * - 若這隻自己找得到指定套裝（第 0 階）或只需放寬主屬性（第 1 階），
   *   之後所有補位／多樣化搜尋都不得再往下放寬到破套（第 2 階）。
   * - 只有當這隻連單獨都配不到指定套裝時（overrideIdx >= 2），才允許破套。
   * 這樣才不會因為隊友暫時搶走符文，就錯誤地把可達成的套裝解放掉。
   */
  const setCeilingOf = (i: number) => (overrideIdx[i] <= 1 ? 1 : ladder.length - 1);
  const strictSetsFeasible = overrideIdx.every((idx) => idx <= 1);

  // 第二輪：排除「與其他魔靈重疊」的符文，補足多樣性
  const finalLists: TopBuild[][] = firstLists.map((l) => [...l]);
  if (diversify && firstK < topK) {
    // 其他魔靈目前最好的一組通常會用掉同樣的熱門符文；
    // 先把這些符文排除，才可能產生「換一顆速度符文」之類的替代配裝。
    const bestRunes = firstLists.map((l) => new Set(l[0]?.runeIds ?? []));
    for (let i = 0; i < n; i++) {
      const extra = new Set<number>(contendedRunes(firstLists, i));
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        for (const id of bestRunes[j]) extra.add(id);
      }
      if (extra.size === 0) continue;
      onProgress?.({ stage: "candidates", member: i, total: n });
      const { r } = runLadder(i, [...extra], topK - firstK, overrideIdx[i], {}, setCeilingOf(i));
      finalLists[i] = dedupeBuilds([...finalLists[i], ...r.builds]);
    }
  }

  // 攻擊順序：後面的魔靈可能需要比前面慢，但每隻的最佳配裝通常都集中在
  // 最高速度，排序約束會找不到可行組合。這裡額外產生幾個「速度上限」的
  // 候選（每差 8 速一階），讓 Beam 有不同速度層可以挑。
  if (orderMode) {
    const step = 8;
    const bands = Math.min(6, Math.max(1, teamSize));
    for (let i = 0; i < n; i++) {
      if (orderOf(i) <= 1) continue;
      if (finalLists[i].length === 0) continue;
      const maxSpd = Math.max(...finalLists[i].map((b) => b.stats.spd));
      for (let b = 1; b <= bands; b++) {
        const cap = maxSpd - step * b;
        if (cap <= 0) break;
        onProgress?.({ stage: "candidates", member: i, total: n });
        const r = searchOnce(req, members[i], [], Math.max(4, Math.round(topK / 4)), {
          ...ladder[overrideIdx[i]].over,
          maxSpd: cap,
        });
        nodes += r.nodes;
        truncated = truncated || r.truncated;
        if (r.builds.length) finalLists[i] = dedupeBuilds([...finalLists[i], ...r.builds]);
      }
    }
  }

  const cands: Candidate[][] = finalLists.map((list, i) =>
    list.map((b) =>
      toCandidate(
        b,
        i,
        members[i],
        runeById,
        members[i].sets.filter((s) => s.set > 0 && s.count > 0),
        req.intangible,
      ),
    ),
  );

  // 正規化：每隻魔靈除以自己的最佳分數，避免「打手數字大、輔助被忽略」
  const bestRaw = cands.map((list) => list.reduce((m, c) => Math.max(m, c.value), 0));
  for (const list of cands) {
    for (const c of list) {
      c.norm = bestRaw[c.member] > 0 ? c.value / bestRaw[c.member] : 0;
      c.contribution = c.weight * c.norm;
    }
  }

  const candidates = cands.map((l) => l.length);
  // 回傳的替代隊伍數量上限 100。Beam 寬度至少要跟結果數一樣，
  // 否則「顯示 100 組」時最多只會有 beamWidth 組狀態可以選。
  const altCount = Math.max(1, Math.min(100, Math.round(req.alternatives ?? 3)));
  const width = Math.max(4, Math.min(512, Math.max(Math.round(req.beamWidth || 48), altCount)));

  // 最難配的先處理（候選最少），可以更早剪掉不可能的分支；
  // 有優先順序時，先處理高優先的魔靈，字典序比較才有意義。
  // 有攻擊順序時，先處理前面的魔靈，讓它先拿到最快的符文，
  // 後面的魔靈再用較慢的速度層補齊（否則高分狀態會把慢速組合剪掉）。
  const order = members
    .map((_, i) => i)
    .sort((a, b) => {
      if (orderMode) {
        const d = orderOf(a) - orderOf(b);
        if (d !== 0) return d;
      }
      if (priorityMode && rankOf[a] !== rankOf[b]) return rankOf[a] - rankOf[b];
      return cands[a].length - cands[b].length || members[b].weight - members[a].weight;
    });

  /**
   * 嚴格套裝的補位搜尋（DFS）：
   * 當 Beam 的精簡狀態全部互相搶同一批符文（例如三隻都要暴走＋意志＋高速），
   * 後面的魔靈會找不到不重複的符文。這時不能直接解放套裝，而是逐隻重新用
   * 「已用符文排除」的方式找下一組指定套裝配裝，必要時回溯前面的魔靈換一組，
   * 真的找不到才交給放寬階梯。只在所有成員都做得到指定套裝時啟用。
   */
  const findStrictAssignment = (): State | null => {
    if (!strictSetsFeasible) return null;
    const picks = new Array<Candidate | null>(n).fill(null);
    const used = new Set<number>();
    const deadline = Date.now() + 4000;
    const maxCalls = 260;
    let calls = 0;
    const dfs = (depth: number): boolean => {
      if (depth === n) return true;
      if (calls >= maxCalls || Date.now() > deadline) return false;
      const mi = order[depth];
      const remain = n - depth;
      // 倒數第二隻要多留一些不同配法給最後一隻；最後一隻只需找一組可行解
      const branchK = remain <= 1 ? 4 : remain === 2 ? 72 : 48;
      const partial: State = { picks, used, total: 0, eff: 0, spd: 0, keys: [] };
      calls++;
      const { r } = runLadder(mi, [...used], branchK, overrideIdx[mi], orderBounds(mi, partial), 1);
      for (const b of r.builds) {
        if (calls > maxCalls || Date.now() > deadline) return false;
        const c = toCandidate(b, mi, members[mi], runeById, requiredOf(mi), req.intangible);
        c.norm = bestRaw[mi] > 0 ? Math.min(1, c.value / bestRaw[mi]) : 0;
        c.contribution = c.weight * c.norm;
        picks[mi] = c;
        for (const id of c.runeIds) used.add(id);
        if (remain === 1 || dfs(depth + 1)) return true;
        for (const id of c.runeIds) used.delete(id);
        picks[mi] = null;
      }
      return false;
    };
    if (!dfs(0)) return null;
    const allUsed = new Set<number>();
    const keys = new Array<number>(n).fill(0);
    let total = 0;
    let eff = 0;
    let spd = 0;
    for (let i = 0; i < n; i++) {
      const c = picks[i];
      if (!c) return null;
      keys[rankOf[i]] = c.norm;
      total += c.contribution;
      eff += c.eff;
      spd += c.stats.spd;
      for (const id of c.runeIds) allUsed.add(id);
      // 把修復找到的配裝也加入候選，讓後續邏輯可沿用
      if (!cands[i].some((x) => x.runeIds.join(",") === c.runeIds.join(","))) cands[i].push(c);
    }
    return { picks, used: allUsed, total, eff, spd, keys };
  };

  // ── Stage B：Beam Search ──
  let states: State[] = [
    {
      picks: new Array<Candidate | null>(n).fill(null),
      used: new Set<number>(),
      total: 0,
      eff: 0,
      spd: 0,
      keys: new Array<number>(n).fill(0),
    },
  ];

  const extend = (mi: number, from: State[], list: Candidate[]): State[] => {
    const next: State[] = [];
    for (const st of from) {
      for (const c of list) {
        let conflict = false;
        for (const id of c.runeIds) {
          if (st.used.has(id)) {
            conflict = true;
            break;
          }
        }
        if (conflict) continue;
        // 攻擊順序：同一隊內前面的魔靈一定要比後面的快
        if (!fitsOrder(st.picks, mi, c)) {
          orderRejected++;
          continue;
        }
        const used = new Set(st.used);
        for (const id of c.runeIds) used.add(id);
        const picks = st.picks.slice();
        picks[mi] = c;
        const keys = st.keys.slice();
        keys[rankOf[mi]] = c.norm;
        next.push({
          picks,
          used,
          keys,
          total: st.total + c.contribution,
          eff: st.eff + c.eff,
          spd: st.spd + c.stats.spd,
        });
      }
    }
    return next;
  };

  const requiredOf = (i: number) => members[i].sets.filter((s) => s.set > 0 && s.count > 0);

  for (const mi of order) {
    onProgress?.({ stage: "search", member: mi, total: n });
    orderRejected = 0;
    let next = extend(mi, states, cands[mi]);

    // 候選全是同一批熱門符文時（例如 3 隻同型坦克），Beam 可能全部衝突。
    // 這時以目前最佳狀態為底，重新搜尋「完全避開已用符文」的配裝補位；
    // 只是後備方案，一般情況仍以 Beam 的聯合挑選為準。
    // 若是攻擊順序卡住（後面的魔靈比前面快），也順便帶入速度上限重新搜尋。
    for (let attempt = 0; next.length === 0 && attempt < 4; attempt++) {
      const key = (c: Candidate) => c.runeIds.join(",");
      const have = new Set(cands[mi].map(key));
      let added = false;
      for (const baseState of states.slice(0, 12)) {
        const { r } = runLadder(
          mi,
          [...baseState.used],
          Math.max(8, topK),
          overrideIdx[mi],
          orderBounds(mi, baseState),
          setCeilingOf(mi),
        );
        const fresh = r.builds
          .map((b) => toCandidate(b, mi, members[mi], runeById, requiredOf(mi), req.intangible))
          .filter((c) => !c.runeIds.some((id) => baseState.used.has(id)) && !have.has(key(c)));
        if (fresh.length === 0) continue;
        for (const c of fresh) {
          c.norm = bestRaw[mi] > 0 ? Math.min(1, c.value / bestRaw[mi]) : 0;
          c.contribution = c.weight * c.norm;
          cands[mi].push(c);
          have.add(key(c));
        }
        added = true;
        break;
      }
      if (!added) break;
      next = extend(mi, states, cands[mi]);
    }

    if (next.length === 0) {
      // 先嘗試在「不改套裝」的前提下重新分配符文（可回溯前面的魔靈換配法）
      const repaired = findStrictAssignment();
      if (repaired) {
        return {
          ok: true,
          plan: {
            ...toPlan(repaired, members),
            speedShortfall,
            alternatives: [],
            nodes,
            searchMs: Date.now() - t0,
            truncated,
            candidates,
            notes,
          },
        };
      }
      const who = members[mi].label ?? `第 ${mi + 1} 隻`;
      if (orderMode && orderRejected > 0) {
        // 找出是哪一對順序 / 速度下限卡住，直接告訴使用者要調哪一隻
        const oi = orderOf(mi);
        const sample = states[0];
        const speeds = cands[mi].map((c) => c.stats.spd);
        const candMax = speeds.length ? Math.max(...speeds) : Infinity;
        const candMin = speeds.length ? Math.min(...speeds) : 0;
        let detail = "";
        if (sample) {
          for (let j = 0; j < n; j++) {
            if (j === mi || teamOf(j) !== teamOf(mi)) continue;
            const p = sample.picks[j];
            if (!p) continue;
            const oj = orderOf(j);
            if (oj === oi) continue;
            const other = members[j].label ?? `第 ${j + 1} 隻`;
            const minSpd = members[mi].min.spd ?? 0;
            const maxSpd = members[mi].max?.spd;
            if (oi > oj) {
              detail =
                `「${who}」被排在順序 ${oi}，必須比前一位「${other}」（順序 ${oj}，速度 ${p.stats.spd}）慢；` +
                (minSpd > 0
                  ? `但它的速度下限是 ${minSpd}，`
                  : `但它的候選配裝最快只有 ${Number.isFinite(candMax) ? candMax : "—"}，`) +
                `兩者無法同時成立。請提高「${other}」的速度，或降低「${who}」的速度下限${maxSpd != null ? `／速度上限 ${maxSpd}` : ""}。`;
              break;
            }
            detail =
              `「${who}」被排在順序 ${oi}，必須比後一位「${other}」（順序 ${oj}，速度 ${p.stats.spd}）快；` +
              (maxSpd != null
                ? `但它的速度上限是 ${maxSpd}，`
                : `但候選配裝最快只有 ${Number.isFinite(candMax) ? candMax : "—"}，`) +
              `找不到更快的配裝。請提高「${who}」的速度上限，或降低「${other}」的速度。`;
            break;
          }
        }
        return {
          ok: false,
          error:
            detail ||
            `攻擊順序衝突：「${who}」找不到符合速度順序的配裝（目前候選速度 ${Number.isFinite(candMin) ? candMin : "—"}–${Number.isFinite(candMax) ? candMax : "—"}）。前面的魔靈必須比後面快，請調整攻擊順序、放寬速度 / Tick 下限，或減少互相搶速度的符文限制。`,
          unitId: members[mi].unitId,
        };
      }
      return {
        ok: false,
        error: `符文衝突：第 ${mi + 1} 隻（${members[mi].label ?? "魔靈"}）找不到不重複的可用符文。請放寬套裝 / Tick 條件、增加候選數，或先排除部分符文。`,
        unitId: members[mi].unitId,
      };
    }
    next.sort((a, b) => cmpState(b, a));
    states = next.slice(0, width);
  }

  // ── Stage C：局部改良（1-opt） ──
  const refine = (state: State): State => {
    let best = state;
    for (let pass = 0; pass < 2; pass++) {
      let improved = false;
      for (let i = 0; i < n; i++) {
        const current = best.picks[i];
        if (!current) continue;
        const usedOthers = new Set<number>();
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          for (const id of best.picks[j]?.runeIds ?? []) usedOthers.add(id);
        }
        let bestCand = current;
        let bestState = best;
        for (const c of cands[i]) {
          if (c === current) continue;
          if (c.runeIds.some((id) => usedOthers.has(id))) continue;
          // 改良時也要維持攻擊順序
          if (!fitsOrder(best.picks, i, c)) continue;
          const keys = best.keys.slice();
          keys[rankOf[i]] = c.norm;
          const trial: State = {
            picks: best.picks,
            used: best.used,
            keys,
            total: best.total - current.contribution + c.contribution,
            eff: best.eff - current.eff + c.eff,
            spd: best.spd - current.stats.spd + c.stats.spd,
          };
          if (cmpState(trial, bestState) > 0) {
            bestState = trial;
            bestCand = c;
          }
        }
        if (bestCand !== current) {
          const picks = best.picks.slice();
          picks[i] = bestCand;
          const used = new Set<number>();
          for (const p of picks) for (const id of p?.runeIds ?? []) used.add(id);
          best = { ...bestState, picks, used };
          improved = true;
        }
      }
      if (!improved) break;
    }
    return best;
  };

  onProgress?.({ stage: "refine", member: n - 1, total: n });
  const refined = states.map(refine);
  // 1-opt 會把分數相同的 Beam 狀態收斂到同一隊（例如三隻都能拿到滿分時），
  // 只留 refined 會讓「可用隊伍」看起來很少。這裡把改良前的 Beam 狀態也當成
  // 替代隊伍一起排序：分數高的改良版優先，其餘保留不同符文分配的選擇。
  const pooled = [...refined, ...states];
  pooled.sort((a, b) => cmpState(b, a));

  // 去重（不同 Beam 狀態可能被改良成同一隊）
  const seen = new Set<string>();
  const unique: State[] = [];
  for (const st of pooled) {
    const key = st.picks
      .map((p) => p?.runeIds.join(",") ?? "")
      .join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(st);
  }

  const elapsed = Date.now() - t0;
  const plans = unique.slice(0, altCount).map((st) => ({ ...toPlan(st, members), speedShortfall }));
  const top = plans[0];
  if (!top) return { ok: false, error: "找不到可行的隊伍配置" };

  const alternatives = plans.slice(1).map((p) => ({
    ...p,
    speedShortfall,
    nodes,
    searchMs: elapsed,
    truncated,
    candidates,
    notes,
  }));

  return {
    ok: true,
    plan: {
      ...top,
      speedShortfall,
      alternatives,
      nodes,
      searchMs: elapsed,
      truncated,
      candidates,
      notes,
      teamScore: top.teamScore,
    },
  };
}

function toPlan(state: State, members: TeamMemberSpec[]): TeamPlan {
  const builds: TeamBuild[] = [];
  let totalEff = 0;
  for (let i = 0; i < members.length; i++) {
    const c = state.picks[i];
    if (!c) continue;
    totalEff += c.eff;
    builds.push({
      unitId: members[i].unitId,
      master: members[i].master,
      role: members[i].role,
      runeIds: c.runeIds,
      stats: c.stats,
      ehp: c.ehp,
      sets: c.sets,
      score: c.value,
      norm: c.norm,
      weight: c.weight,
      contribution: c.contribution,
      eff: c.eff,
      focusFit: c.fit,
      objective: members[i].skillObjective ? "skill" : (members[i].objective ?? roleObjective(members[i].role)),
      priority: members[i].priority ?? 0,
      order: members[i].order ?? 1,
      skillName: members[i].skillObjective?.skill.n,
    });
  }
  return {
    members: builds,
    teamScore: state.total,
    totalEff: builds.length > 0 ? totalEff / builds.length : 0,
    nodes: 0,
    searchMs: 0,
    truncated: false,
    alternatives: [],
    candidates: [],
    notes: [],
  };
}

/** 檢查每個位置的可用符文是否足夠（開跑前的預檢） */
export function runeSupply(
  runes: Rune[],
  teamUnitIds: number[],
  excludeRunes: number[],
  lockedRunes: number[],
  need = teamUnitIds.length,
): { slot: number; count: number; need: number }[] {
  const exclude = new Set(excludeRunes);
  const locked = new Set(lockedRunes);
  const team = new Set(teamUnitIds);
  const out: { slot: number; count: number; need: number }[] = [];
  for (let slot = 1; slot <= 6; slot++) {
    let count = 0;
    for (const r of runes) {
      if (r.slot !== slot) continue;
      if (exclude.has(r.id)) continue;
      if (locked.has(r.id) && !team.has(r.occupied)) continue;
      count++;
    }
    out.push({ slot, count, need });
  }
  return out;
}

/** 把每隻魔靈的目標分數換算成「個人最佳百分比」，供 UI 顯示 */
export function planDeltas(plan: TeamPlan, plans: TeamPlan[]): number[] {
  return plan.members.map((m) => {
    let best = m.norm;
    for (const p of plans) {
      const x = p.members.find((y) => y.unitId === m.unitId);
      if (x) best = Math.max(best, x.norm);
    }
    return best > 0 ? m.norm / best : 1;
  });
}

/** 供測試 / 除錯：直接用一組符文 id 算隊伍分數（不含搜尋） */
export function scoreTeam(
  members: TeamMemberSpec[],
  picks: { unitId: number; runeIds: number[]; stats: Stats }[],
): number {
  return members.reduce((sum, m) => {
    const p = picks.find((x) => x.unitId === m.unitId);
    if (!p) return sum;
    const objective = m.skillObjective ? "skill" : (m.objective ?? roleObjective(m.role));
    return sum + m.weight * objectiveOf(p.stats, objective, m.skillObjective);
  }, 0);
}

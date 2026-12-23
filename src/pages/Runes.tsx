import { useCallback, useEffect, useMemo, useState } from "react";
import { Gem, Plus, Search, Trash2, X } from "lucide-react";
import { unitLabel, useStore } from "../store";
import { RUNE_SETS, SET_BY_ID, STAT_TYPES } from "../lib/constants";
import { EFFICIENCY_WEIGHT_OPTIONS, SWOP_EFFICIENCY_WEIGHTS, normalizeEfficiencyWeights, runeScore } from "../lib/stats";
import { describeRuneTag, matchesRuneTag, newRuneTag } from "../lib/runeTags";
import { grindMax, grindStatSuffix } from "../lib/grind";
import { averageRankPercent, summarizeRanks } from "../lib/rankings";
import { buildUsageIndex, usageText } from "../lib/usage";
import { useRankIndex } from "../components/RankProvider";
import { Modal, NumberInput, RuneCard, fmt, setColor, statText } from "../components/ui";
import RuneTagEditor from "../components/RuneTagEditor";
import type { Rune, RuneTagRule } from "../lib/types";

/** 主屬性 / 副屬性的篩選順序：速度、百分比、爆擊、命中抵抗、固定值 */
const STAT_OPTIONS = [8, 2, 4, 6, 9, 10, 11, 12, 1, 3, 5];
const SLOTS = [1, 2, 3, 4, 5, 6];
/** 遊戲內魔靈分類編號（unit_marker_list.lock_type 1–8） */
const CATEGORIES = [1, 2, 3, 4, 5, 6, 7, 8];

type AncientFilter = "all" | "only" | "exclude";
type GrindFilter = "all" | "grinded" | "none" | "headroom" | "max";
type UsageFilter = "all" | "deck" | "rta" | "any" | "none";
type LockFilter = "all" | "locked" | "unlocked";

export default function RunesPage() {
  const account = useStore((s) => s.account);
  const lockedRunes = useStore((s) => s.settings.lockedRunes);
  const excludedRunes = useStore((s) => s.settings.excludedRunes);
  const rankHeroGrind = useStore((s) => s.settings.rankHeroGrind);
  const setRankHeroGrind = useStore((s) => s.setRankHeroGrind);
  const effWeights = useStore((s) => s.settings.effWeights);
  const setEfficiencyWeights = useStore((s) => s.setEfficiencyWeights);
  const runeTags = useStore((s) => s.settings.runeTags);
  const setRuneTags = useStore((s) => s.setRuneTags);
  const toggleRuneFlag = useStore((s) => s.toggleRuneFlag);
  const lockedSet = useMemo(() => new Set(lockedRunes), [lockedRunes]);
  const excludedSet = useMemo(() => new Set(excludedRunes), [excludedRunes]);
  const [q, setQ] = useState("");
  const [setId, setSetId] = useState(0);
  const [slots, setSlots] = useState<number[]>([]);
  const [categories, setCategories] = useState<number[]>([]);
  const [weightOpen, setWeightOpen] = useState(false);
  const [weightDraft, setWeightDraft] = useState(effWeights);
  const [grade, setGrade] = useState(0);
  const [mainStat, setMainStat] = useState(0);
  const [subStat, setSubStat] = useState(0);
  const [subMin, setSubMin] = useState(0);
  const [prefixStat, setPrefixStat] = useState(0);
  const [ancient, setAncient] = useState<AncientFilter>("all");
  const [grindState, setGrindState] = useState<GrindFilter>("all");
  const [onlyFree, setOnlyFree] = useState(false);
  const [lockFilter, setLockFilter] = useState<LockFilter>("all");
  const [onlyExcluded, setOnlyExcluded] = useState(false);
  const [usage, setUsage] = useState<UsageFilter>("all");
  const [rankMin, setRankMin] = useState(0);
  const [minEff, setMinEff] = useState(0);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [editingTag, setEditingTag] = useState<RuneTagRule | null>(null);
  const [sort, setSort] = useState<"eff" | "score" | "grade" | "spd" | "slot" | "rank" | "rank-desc">("eff");
  const [take, setTake] = useState(150);
  const [detail, setDetail] = useState<Rune | null>(null);
  const ranks = useRankIndex();
  const usageIndex = useMemo(() => buildUsageIndex(account), [account]);

  // 換篩選條件時回到第一頁，避免停在舊的「載入更多」數量
  useEffect(() => {
    setTake(150);
  }, [q, setId, slots, categories, grade, mainStat, subStat, subMin, prefixStat, ancient, grindState, onlyFree, lockFilter, onlyExcluded, usage, rankMin, minEff, sort, tagFilter]);

  // 頁頭統計：有多少符文在預設隊 / RTA 使用中
  const usageCounts = useMemo(() => {
    let deck = 0;
    let rta = 0;
    for (const u of usageIndex.runes.values()) {
      if (u.deck) deck++;
      if (u.rta) rta++;
    }
    return { deck, rta };
  }, [usageIndex]);

  const owner = useMemo(() => {
    const m = new Map<number, string>();
    if (!account) return m;
    for (const u of account.units) for (const rid of u.runes) m.set(rid, unitLabel(u));
    return m;
  }, [account]);

  /** 符文 → 目前裝備者所屬的魔靈分類（遊戲內 1–8） */
  const ownerCategory = useMemo(() => {
    const m = new Map<number, number>();
    if (!account) return m;
    for (const u of account.units) {
      if (!u.category) continue;
      for (const rid of u.runes) m.set(rid, u.category);
    }
    return m;
  }, [account]);

  /** 每顆符文符合的自行分類（只算啟用中的規則） */
  const tagsOfRune = useMemo(() => {
    const map = new Map<number, RuneTagRule[]>();
    if (!account) return map;
    const active = runeTags.filter((rule) => rule.enabled);
    if (active.length === 0) return map;
    for (const r of account.runes) {
      const hit = active.filter((rule) => matchesRuneTag(rule, r));
      if (hit.length > 0) map.set(r.id, hit);
    }
    return map;
  }, [account, runeTags]);

  /** 每個分類目前有幾顆符文 */
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const list of tagsOfRune.values()) {
      for (const rule of list) counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
    }
    return counts;
  }, [tagsOfRune]);

  const tagNamesOf = useCallback(
    (id: number) => tagsOfRune.get(id)?.map((rule) => rule.name),
    [tagsOfRune],
  );

  const saveTagRule = (rule: RuneTagRule) => {
    setRuneTags(
      runeTags.some((x) => x.id === rule.id)
        ? runeTags.map((x) => (x.id === rule.id ? rule : x))
        : [...runeTags, rule],
    );
    setEditingTag(null);
  };

  const removeTagRule = (rule: RuneTagRule) => {
    if (!confirm(`要刪除自行分類「${rule.name}」嗎？`)) return;
    setRuneTags(runeTags.filter((x) => x.id !== rule.id));
    setTagFilter((prev) => prev.filter((id) => id !== rule.id));
  };

  const toggleTagEnabled = (rule: RuneTagRule) => {
    setRuneTags(runeTags.map((x) => (x.id === rule.id ? { ...x, enabled: !x.enabled } : x)));
    // 停用後就不可能再有符文符合，順便把它從篩選移除
    if (rule.enabled) setTagFilter((prev) => prev.filter((id) => id !== rule.id));
  };

  const toggleTagFilter = (id: string) => {
    setTagFilter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runes = useMemo(() => {
    if (!account) return [];
    let arr = account.runes.filter((r) => {
      if (setId && r.set !== setId) return false;
      if (slots.length > 0 && !slots.includes(r.slot)) return false;
      if (categories.length > 0) {
        const cat = ownerCategory.get(r.id);
        if (cat === undefined || !categories.includes(cat)) return false;
      }
      if (tagFilter.length > 0) {
        const hit = tagsOfRune.get(r.id);
        if (!hit || !hit.some((rule) => tagFilter.includes(rule.id))) return false;
      }
      if (grade && r.grade !== grade) return false;
      if (mainStat && r.main.t !== mainStat) return false;
      if (prefixStat === -1 ? !(r.prefix.t > 0) : prefixStat > 0 && r.prefix.t !== prefixStat) return false;
      if (subStat) {
        const sub = r.subs.find((s) => s.t === subStat);
        if (!sub) return false;
        if (subMin > 0 && sub.v + (sub.g ?? 0) < subMin) return false;
      }
      if (ancient === "only" && !r.ancient) return false;
      if (ancient === "exclude" && r.ancient) return false;
      if (grindState !== "all") {
        const grindable = r.subs.filter((s) => grindMax(s.t, r.ancient) > 0);
        const total = grindable.reduce((n, s) => n + (s.g ?? 0), 0);
        const headroom = grindable.some((s) => (s.g ?? 0) < grindMax(s.t, r.ancient));
        if (grindState === "grinded" && total <= 0) return false;
        if (grindState === "none" && total > 0) return false;
        if (grindState === "headroom" && !headroom) return false;
        if (grindState === "max" && (!grindable.length || headroom)) return false;
      }
      if (onlyFree && r.occupied > 0) return false;
      if (lockFilter === "locked" && !lockedSet.has(r.id)) return false;
      if (lockFilter === "unlocked" && lockedSet.has(r.id)) return false;
      if (onlyExcluded && !excludedSet.has(r.id)) return false;
      if (usage !== "all") {
        const u = usageIndex.runes.get(r.id);
        const inDeck = !!u?.deck;
        const inRta = !!u?.rta;
        if (usage === "deck" && !inDeck) return false;
        if (usage === "rta" && !inRta) return false;
        if (usage === "any" && !inDeck && !inRta) return false;
        if (usage === "none" && (inDeck || inRta)) return false;
      }
      if (rankMin > 0) {
        // 賣符文用：連最好的一條副屬都要在門檻之後，才算「所有屬性都排得後」
        const summary = summarizeRanks(ranks?.runes.get(r.id)?.subs);
        if (summary.count < 2 || summary.best * 100 < rankMin) return false;
      }
      if (minEff && r.eff < minEff) return false;
      if (q) {
        const text = [
          SET_BY_ID[r.set]?.name ?? "",
          SET_BY_ID[r.set]?.en ?? "",
          STAT_TYPES[r.main.t]?.label ?? "",
          STAT_TYPES[r.prefix.t]?.label ?? "",
          ...r.subs.map((s) => STAT_TYPES[s.t]?.label ?? ""),
          owner.get(r.id) ?? "",
        ].join(" ").toLowerCase();
        if (!text.includes(q.toLowerCase())) return false;
      }
      return true;
    });
    arr = arr.sort((a, b) => {
      if (sort === "eff") return b.eff - a.eff;
      if (sort === "score") return runeScore(b) - runeScore(a) || b.eff - a.eff;
      if (sort === "grade") return b.grade - a.grade || b.eff - a.eff;
      if (sort === "slot") return a.slot - b.slot || b.eff - a.eff;
      if (sort === "rank") {
        // 副屬排名：四條副屬在同組的百分位平均，越前面（100%）越好
        const ra = averageRankPercent(ranks?.runes.get(a.id)?.subs);
        const rb = averageRankPercent(ranks?.runes.get(b.id)?.subs);
        return ra - rb || b.eff - a.eff;
      }
      if (sort === "rank-desc") {
        // 差 → 好：連最好那條都排得後的先列出，適合逐顆檢查是否可以賣
        const ra = summarizeRanks(ranks?.runes.get(a.id)?.subs);
        const rb = summarizeRanks(ranks?.runes.get(b.id)?.subs);
        return rb.best - ra.best || rb.avg - ra.avg || a.eff - b.eff;
      }
      const sa = a.subs.find((s) => s.t === 8)?.v ?? 0;
      const sb = b.subs.find((s) => s.t === 8)?.v ?? 0;
      return sb - sa || b.eff - a.eff;
    });
    return arr;
  }, [account, q, setId, slots, categories, grade, mainStat, subStat, subMin, prefixStat, ancient, grindState, onlyFree, lockFilter, onlyExcluded, usage, rankMin, minEff, sort, tagFilter, tagsOfRune, owner, ownerCategory, lockedSet, excludedSet, ranks, usageIndex]);

  const dirty =
    !!q || setId !== 0 || slots.length > 0 || categories.length > 0 || tagFilter.length > 0 || grade !== 0 || mainStat !== 0 ||
    subStat !== 0 || subMin !== 0 || prefixStat !== 0 || ancient !== "all" ||
    grindState !== "all" || onlyFree || lockFilter !== "all" || onlyExcluded ||
    usage !== "all" || rankMin > 0 || minEff > 0;

  const clearFilters = () => {
    setQ("");
    setSetId(0);
    setSlots([]);
    setCategories([]);
    setTagFilter([]);
    setGrade(0);
    setMainStat(0);
    setSubStat(0);
    setSubMin(0);
    setPrefixStat(0);
    setAncient("all");
    setGrindState("all");
    setOnlyFree(false);
    setLockFilter("all");
    setOnlyExcluded(false);
    setUsage("all");
    setRankMin(0);
    setMinEff(0);
  };

  /** 一鍵找出「未在預設隊 / RTA、未鎖定、四條副屬全部排最後 20%」的符文 */
  const sellCandidates = () => {
    clearFilters();
    setUsage("none");
    setRankMin(80);
    setLockFilter("unlocked");
    setSort("rank-desc");
  };

  const toggleSlot = (n: number) => {
    setSlots((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((a, b) => a - b)));
  };

  const toggleCategory = (n: number) => {
    setCategories((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((a, b) => a - b)));
  };

  if (!account) return <div className="empty"><Gem size={40} /><div>尚未匯入存檔</div></div>;

  const shown = runes.slice(0, take);
  const detailRank = detail ? summarizeRanks(ranks?.runes.get(detail.id)?.subs) : null;

  return (
    <>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="card-head">
          <div>
            <div className="card-title">
              自行分類 <span className="dim tiny" style={{ fontWeight: 400 }}>符合條件的符文會自動掛上標籤</span>
            </div>
            <div className="card-sub">名稱與條件都可以自己改；精煉建議頁也能用這些分類篩選。</div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {tagFilter.length > 0 && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTagFilter([])}>
                <X size={13} /> 取消標籤篩選
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => setEditingTag(newRuneTag())}>
              <Plus size={13} /> 新增分類
            </button>
          </div>
        </div>
        <div className="card-pad col" style={{ gap: 8 }}>
          {runeTags.length === 0 && (
            <div className="empty" style={{ padding: "18px 0" }}>
              還沒有自行分類，按右上角「新增分類」建立第一個。
            </div>
          )}
          {runeTags.map((rule) => {
            const count = tagCounts.get(rule.id) ?? 0;
            const on = tagFilter.includes(rule.id);
            return (
              <div className="tag-rule-row" key={rule.id}>
                <button
                  type="button"
                  className={`chip ${on ? "gold" : "muted"}`}
                  style={{ cursor: "pointer", opacity: rule.enabled ? 1 : 0.55 }}
                  aria-pressed={on}
                  onClick={() => toggleTagFilter(rule.id)}
                  title={on ? "取消用這個分類篩選" : "用這個分類篩選下面的符文"}
                >
                  {rule.name} · {count}
                </button>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div className="tag-rule-desc">{describeRuneTag(rule)}</div>
                </div>
                <button
                  type="button"
                  className={`chip ${rule.enabled ? "muted" : "gold"}`}
                  style={{ cursor: "pointer" }}
                  onClick={() => toggleTagEnabled(rule)}
                  title={rule.enabled ? "停用：不再標記、也不出現在篩選" : "啟用這個分類"}
                >
                  {rule.enabled ? "啟用中" : "已停用"}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditingTag(rule)}>
                  編輯
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-icon"
                  title="刪除這個分類"
                  onClick={() => removeTagRule(rule)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div className="card-title">
            符文倉庫 <span className="dim tiny" style={{ fontWeight: 400 }}>共 {fmt(runes.length)} 顆</span>
            <a className="chip gold" href="#/enchant" style={{ marginLeft: 8, textDecoration: "none" }} title="列出可用持有素材精魔／精煉到 12+9、11+7 的符文">
              精煉／精魔建議 →
            </a>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <span
              className="chip muted"
              title="每條副屬性後面的數字是「名次 / 同組有這條副屬的數量」，1 = 最高。分組方式與遊戲一致：同套裝、同號碼（遠古與一般一起計）。"
            >
              副屬排名＝同套裝同號碼
            </span>
            <button
              type="button"
              className={`chip ${rankHeroGrind ? "gold" : "muted"}`}
              style={{ cursor: "pointer" }}
              aria-pressed={rankHeroGrind}
              onClick={() => setRankHeroGrind(!rankHeroGrind)}
              title="假設每條可精煉副屬都精煉到英雄磨石上限：例如體力% +6 會當成 +7 計算；已超過英雄上限的傳說精煉（例如 +9）保留原值。遠古符文使用遠古英雄上限。只影響排名，不會改變卡片顯示的實際數值。"
            >
              {rankHeroGrind ? "✓ " : ""}英雄精煉滿
            </button>
            <span
              className="chip muted"
              title="存檔匯出當下，遊戲內預設隊 / 防守隊使用中的符文數量"
            >
              預設隊 {fmt(usageCounts.deck)}
            </span>
            <span className="chip muted" title="存檔匯出當下，世界競技場（RTA）配裝使用中的符文數量">
              RTA {fmt(usageCounts.rta)}
            </span>
            <span className="chip muted" title="符合篩選 / 全部符文">顯示 {fmt(runes.length)} / {fmt(account.runes.length)} 顆</span>
            {dirty && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={clearFilters}>
                <X size={13} /> 清除篩選
              </button>
            )}
          </div>
        </div>

        <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 10, borderBottom: "1px solid var(--line-soft)" }}>
          <div className="row wrap filter-row" style={{ gap: 8 }}>
            <div style={{ position: "relative" }}>
              <Search size={13} style={{ position: "absolute", left: 9, top: 10, color: "var(--muted-2)" }} />
              <input className="input" style={{ width: 200, paddingLeft: 28 }} placeholder="搜尋套裝 / 屬性 / 擁有者" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="select" style={{ width: 130 }} value={setId} onChange={(e) => setSetId(Number(e.target.value))}>
              <option value={0}>全部套裝</option>
              {RUNE_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className="select" style={{ width: 130 }} value={mainStat} onChange={(e) => setMainStat(Number(e.target.value))} title="依主屬性篩選">
              <option value={0}>全部主屬性</option>
              {STAT_OPTIONS.map((t) => <option key={t} value={t}>{STAT_TYPES[t]?.label}</option>)}
            </select>
            <select className="select" style={{ width: 130 }} value={subStat} onChange={(e) => { setSubStat(Number(e.target.value)); setSubMin(0); }} title="必須含有這條副屬性">
              <option value={0}>全部副屬性</option>
              {STAT_OPTIONS.map((t) => <option key={t} value={t}>{STAT_TYPES[t]?.label}</option>)}
            </select>
            {subStat > 0 && (
              <div className="row" style={{ gap: 4 }} title="副屬性的最低數值（含精煉）">
                <span className="tiny dim">≥</span>
                <NumberInput className="input mono" style={{ width: 72 }} min={0} max={3000} step={1} value={subMin} onChange={setSubMin} />
                <span className="tiny dim">{grindStatSuffix(subStat)}</span>
              </div>
            )}
            <select className="select" style={{ width: 136 }} value={prefixStat} onChange={(e) => setPrefixStat(Number(e.target.value))} title="依固有屬性篩選">
              <option value={0}>全部固有屬性</option>
              <option value={-1}>有固有屬性</option>
              {STAT_OPTIONS.map((t) => <option key={t} value={t}>{STAT_TYPES[t]?.label}</option>)}
            </select>
          </div>

          <div className="row wrap" style={{ gap: 8 }}>
            <span className="tiny dim" title="遊戲內魔靈分類（魔靈管理 → 分類 1–8）；只顯示目前裝備在該分類魔靈身上的符文">類別</span>
            <button
              type="button"
              className={`chip ${categories.length === 0 ? "gold" : "muted"}`}
              style={{ cursor: "pointer" }}
              aria-pressed={categories.length === 0}
              onClick={() => setCategories([])}
            >
              全部
            </button>
            {CATEGORIES.map((n) => {
              const custom = account.categoryNames?.[n]?.trim();
              return (
                <button
                  key={n}
                  type="button"
                  className={`chip ${categories.includes(n) ? "gold" : "muted"}`}
                  style={{ cursor: "pointer", minWidth: 34, justifyContent: "center" }}
                  aria-pressed={categories.includes(n)}
                  onClick={() => toggleCategory(n)}
                  title={`${custom ? `分類 ${n}「${custom}」` : `分類 ${n}`}（可多選；依符文目前裝備的魔靈分類）`}
                >
                  {custom || n}
                </button>
              );
            })}
          </div>

          <div className="row wrap" style={{ gap: 8 }}>
            <span className="tiny dim">位置</span>
            <button
              type="button"
              className={`chip ${slots.length === 0 ? "gold" : "muted"}`}
              style={{ cursor: "pointer" }}
              aria-pressed={slots.length === 0}
              onClick={() => setSlots([])}
            >
              全部
            </button>
            {SLOTS.map((n) => (
              <button
                key={n}
                type="button"
                className={`chip ${slots.includes(n) ? "gold" : "muted"}`}
                style={{ cursor: "pointer", minWidth: 34, justifyContent: "center" }}
                aria-pressed={slots.includes(n)}
                onClick={() => toggleSlot(n)}
                title={`位置 ${n}（可多選）`}
              >
                {n}
              </button>
            ))}
            <span style={{ width: 1, height: 18, background: "var(--line-soft)", margin: "0 2px" }} />
            <select className="select" style={{ width: 100 }} value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
              <option value={0}>全部星級</option>
              {[6, 5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}★</option>)}
            </select>
            <select className="select" style={{ width: 116 }} value={ancient} onChange={(e) => setAncient(e.target.value as AncientFilter)}>
              <option value="all">全部符文</option>
              <option value="only">只看遠古</option>
              <option value="exclude">排除遠古</option>
            </select>
            <select className="select" style={{ width: 132 }} value={grindState} onChange={(e) => setGrindState(e.target.value as GrindFilter)} title="依磨石精煉狀態篩選">
              <option value="all">全部精煉</option>
              <option value="grinded">已有精煉</option>
              <option value="none">尚未精煉</option>
              <option value="headroom">還能再精煉</option>
              <option value="max">已精煉到上限</option>
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={usage}
              onChange={(e) => setUsage(e.target.value as UsageFilter)}
              title="存檔匯出當下：是否在遊戲內預設隊 / 防守隊、或世界競技場（RTA）配裝中使用"
            >
              <option value="all">全部使用狀況</option>
              <option value="deck">預設隊使用中</option>
              <option value="rta">RTA 使用中</option>
              <option value="any">預設隊或 RTA</option>
              <option value="none">未在預設隊 / RTA</option>
            </select>
            <select
              className="select"
              style={{ width: 162 }}
              value={rankMin}
              onChange={(e) => setRankMin(Number(e.target.value))}
              title="只留下每一條副屬都排在該組最後 N% 的符文（連最好那一條都要在門檻之後），適合找可以賣的符文"
            >
              <option value={0}>不限副屬排名</option>
              <option value={50}>副屬全排最後 50%</option>
              <option value={70}>副屬全排最後 30%</option>
              <option value={80}>副屬全排最後 20%</option>
              <option value={90}>副屬全排最後 10%</option>
            </select>
            <select className="select" style={{ width: 120 }} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="eff">效率排序</option>
              <option value="score">遊戲分數排序</option>
              <option value="rank">副屬排名（好→差）</option>
              <option value="rank-desc">副屬排名（差→好）</option>
              <option value="spd">速度排序</option>
              <option value="grade">星級排序</option>
              <option value="slot">位置排序</option>
            </select>
          </div>

          <div className="row wrap" style={{ gap: 14 }}>
            <label className="row tiny" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> 只看未裝備
            </label>
            <select className="select" style={{ width: 110 }} value={lockFilter} onChange={(e) => setLockFilter(e.target.value as LockFilter)} title="依鎖定狀態篩選">
              <option value="all">全部鎖定</option>
              <option value="locked">只看鎖定</option>
              <option value="unlocked">只看未鎖定</option>
            </select>
            <label className="row tiny" style={{ gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={onlyExcluded} onChange={(e) => setOnlyExcluded(e.target.checked)} /> 只看排除
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={sellCandidates}
              title="篩選：未在預設隊 / RTA、未鎖定、四條副屬全部排最後 20%，並由差到好排列"
            >
              可賣候選
            </button>
            <button
              type="button"
              className="chip gold"
              style={{ cursor: "pointer" }}
              onClick={() => {
                setWeightDraft(normalizeEfficiencyWeights(effWeights));
                setWeightOpen(true);
              }}
              title="SWOP 效率公式的屬性權重（預設固定體力／攻擊／防禦 0.5，其他 1）；會即時套用到全站效率顯示、排序與篩選"
            >
              效率權重（SWOP）
            </button>
            <div className="row tiny" style={{ gap: 8, flex: 1, maxWidth: 320 }}>
              <span>最低效率 {minEff}%</span>
              <input type="range" min={0} max={160} step={1} value={minEff} onChange={(e) => setMinEff(Number(e.target.value))} style={{ flex: 1 }} />
            </div>
          </div>
        </div>

        <div className="card-pad" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 10 }}>
          {shown.map((r) => (
            <RuneCard
              key={r.id}
              rune={r}
              owner={owner.get(r.id)}
              usage={usageIndex.runes.get(r.id)}
              locked={lockedSet.has(r.id)}
              excluded={excludedSet.has(r.id)}
              onToggleLock={() => toggleRuneFlag("locked", r.id)}
              onToggleExclude={() => toggleRuneFlag("excluded", r.id)}
              tags={tagNamesOf(r.id)}
              onClick={() => setDetail(r)}
            />
          ))}
          {runes.length === 0 && <div className="empty" style={{ gridColumn: "1/-1" }}>沒有符合條件的符文</div>}
        </div>

        {take < runes.length && (
          <div className="card-pad" style={{ display: "flex", justifyContent: "center" }}>
            <button className="btn" onClick={() => setTake((t) => t + 200)}>載入更多（剩餘 {runes.length - take}）</button>
          </div>
        )}
      </div>

      {detail && (
        <Modal title={`符文 #${detail.id}`} onClose={() => setDetail(null)} width={520}>
          <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <RuneCard
                rune={detail}
                owner={owner.get(detail.id)}
                usage={usageIndex.runes.get(detail.id)}
                locked={lockedSet.has(detail.id)}
                excluded={excludedSet.has(detail.id)}
                tags={tagNamesOf(detail.id)}
                onToggleLock={() => toggleRuneFlag("locked", detail.id)}
                onToggleExclude={() => toggleRuneFlag("excluded", detail.id)}
              />
            </div>
            <div style={{ flex: 1.2 }}>
              <div className="kv"><span className="k">套裝</span><span className="v">{SET_BY_ID[detail.set]?.name}（{SET_BY_ID[detail.set]?.pieces} 件）</span></div>
              <div className="kv"><span className="k">位置</span><span className="v">#{detail.slot}</span></div>
              <div className="kv"><span className="k">星級 / 等級</span><span className="v">{detail.grade}★ +{detail.level}</span></div>
              <div className="kv"><span className="k">遊戲分數</span><span className="v gold">◆ {runeScore(detail)}</span></div>
              <div className="kv">
                <span className="k">效率（SWOP 公式）</span>
                <span className="v gold">{detail.eff.toFixed(1)}%</span>
              </div>
              <div className="kv">
                <span className="k">效率上限（+12 前）</span>
                <span className="v">{detail.effMax.toFixed(1)}%</span>
              </div>
              <div className="kv"><span className="k">主屬性</span><span className="v">{statText(detail.main.t, detail.main.v)}</span></div>
              {detail.prefix.t > 0 && <div className="kv"><span className="k">固有屬性</span><span className="v">{statText(detail.prefix.t, detail.prefix.v)}</span></div>}
              <div className="kv"><span className="k">精煉（磨石）</span><span className="v">{[...detail.subs].reduce((s, x) => s + x.g, 0)}</span></div>
              <div className="kv">
                <span className="k">魔靈分類</span>
                <span className="v">
                  {(() => {
                    const cat = ownerCategory.get(detail.id);
                    if (cat === undefined) return "—";
                    const custom = account.categoryNames?.[cat]?.trim();
                    return custom ? `分類 ${cat}「${custom}」` : `分類 ${cat}`;
                  })()}
                </span>
              </div>
              <div className="kv"><span className="k">擁有者</span><span className="v">{owner.get(detail.id) ?? "未裝備"}</span></div>
              <div className="kv">
                <span className="k">自行分類</span>
                <span className="v" title="由符文頁的自行分類規則自動判定">{tagNamesOf(detail.id)?.join("、") ?? "—"}</span>
              </div>
              <div className="kv">
                <span className="k">使用狀況</span>
                <span className="v" title="以存檔匯出當下的預設隊 / 防守隊與 RTA 配裝判斷">{usageText(usageIndex.runes.get(detail.id))}</span>
              </div>
              <div className="kv">
                <span className="k">排名統計</span>
                <span className="v" title={`百分位 0% = 同組第一、100% = 同組最後；只計同組有 2 顆以上的副屬${rankHeroGrind ? "。目前排名假設英雄精煉滿" : ""}`}>
                  {detailRank && detailRank.count >= 2
                    ? `平均 ${Math.round(detailRank.avg * 100)}% · 最好 ${Math.round(detailRank.best * 100)}% · 最差 ${Math.round(detailRank.worst * 100)}%（${detailRank.count} 條）`
                    : "同組太少，無法比較"}
                </span>
              </div>
              <div className="kv"><span className="k">古代符文</span><span className="v">{detail.ancient ? "是" : "否"}</span></div>
              <div className="kv"><span className="k">同組符文</span><span className="v">{ranks?.runes.get(detail.id)?.pool ?? "—"} 顆（同套裝 {detail.slot} 號，遠古與一般一起計）</span></div>
            </div>
          </div>
        </Modal>
      )}

      {editingTag && (
        <RuneTagEditor
          rule={editingTag}
          onSave={saveTagRule}
          onClose={() => setEditingTag(null)}
        />
      )}

      {weightOpen && (
        <Modal title="效率權重（EFFICIENCY WEIGHTS）" onClose={() => setWeightOpen(false)} width={560}>
          <div className="tiny dim" style={{ lineHeight: 1.8, marginBottom: 12 }}>
            跟隨 SWOP 公式：主屬性（依星級最大值 ÷ 6★ 最大值）＋ Σ(副屬性數值 × 權重 ÷ 6★ 同屬性最大值) ＋ 固有屬性 × 權重 ÷ 6★ 上限，加總後 ÷ 2.8 × 100%。
            預設固定體力／攻擊／防禦 0.5、其他屬性 1；拉動滑桿會即時重算全站效率（顯示、排序、最低效率篩選），但不會改變符文面板數值。
          </div>
          <div className="eff-weights-grid">
            {EFFICIENCY_WEIGHT_OPTIONS.map(({ t, label, en }) => {
              const w = weightDraft[t] ?? SWOP_EFFICIENCY_WEIGHTS[t] ?? 1;
              return (
                <label key={t} className="eff-weight-row">
                  <span>
                    {label} <span className="dim">（{en}）</span>：<b className="mono gold">{w.toFixed(1)}</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.1}
                    value={w}
                    onChange={(e) => {
                      const next = { ...weightDraft, [t]: Number(e.target.value) };
                      setWeightDraft(next);
                      setEfficiencyWeights(next);
                    }}
                    aria-label={`${label}效率權重`}
                  />
                </label>
              );
            })}
          </div>
          <div className="row between wrap" style={{ gap: 8, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                const next = { ...SWOP_EFFICIENCY_WEIGHTS };
                setWeightDraft(next);
                setEfficiencyWeights(next);
              }}
            >
              重設 SWOP 預設
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setWeightOpen(false)}>
              完成
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

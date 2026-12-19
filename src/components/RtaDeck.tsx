import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Eye,
  GripVertical,
  History,
  ListOrdered,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Swords,
  Timer,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { accountGameKey, MONSTER_MAP, unitLabel, useStore } from "../store";
import { useAuth } from "../lib/auth";
import { ELEMENTS, RUNE_SETS, SET_BY_ID, STAT_KEYS, STAT_META, type StatKey } from "../lib/constants";
import { rtaView } from "../lib/rta";
import { buildUsageIndex } from "../lib/usage";
import { SPD_AREA_LABEL, spdLeaderApplies, spdLeaderSkill, type SpdLeaderSkill } from "../lib/deckSpeed";
import {
  RTA_DECK_OBJECTIVES,
  RTA_DECK_STORAGE_PREFIX,
  RTA_MAIN_OPTIONS,
  RTA_POOL_MAX,
  RTA_SLOTS_MAX,
  applyRoleDefaults,
  createDeckSlot,
  createEmptyDeck,
  deckSlotMains,
  deckSlotSets,
  orderedSlots,
  removePoolUnits,
  removeSlotFromDeck,
  type RtaDeckObjective,
  type RtaDeckResult,
  type RtaDeckSlot,
  type RtaDeckState,
} from "../lib/rtaDeck";
import {
  RTA_DECK_LIBRARY_SUFFIX,
  RTA_DECK_NAME_MAX,
  activeRtaDeckEntry,
  createEmptyRtaDeckLibrary,
  loadRtaDeckLibrary,
  mergeRtaDeckLibraries,
  newRtaDeckId,
  pullRtaDeckLibrary,
  pushRtaDeckLibrary,
  sanitizeRtaDeckName,
  saveRtaDeckLibrary,
  type RtaDeckLibrary,
} from "../lib/rtaDecks";
import {
  speedGapIssues,
  type RtaDeckPlanMember,
  type RtaDeckPlanOutcome,
  type RtaDeckPlanProgress,
  type RtaDeckPlanRequest,
} from "../lib/rtaDeckPlan";
import {
  type RtaComboPlan,
  type RtaComboRequest,
} from "../lib/rtaCombo";
import {
  RTA_CORE30_MAIN_LABEL,
  RTA_CORE30_SET_LABEL,
  RTA_CORE30_STAT_LABEL,
  optimizeRtaCore30,
  type RtaCore30Result,
  type RtaCore30StatKey,
} from "../lib/rtaCore30";
import {
  RTA_WISH_SAVED_PLANS_MAX,
  RTA_WISH_STAT_KEYS,
  RTA_WISH_STAT_LABEL,
  cleanRtaUnitWish,
  cleanRtaWishSavedPlans,
  createEmptyRtaWishSpeedChain,
  createRtaWishSavedPlanId,
  planRtaWishes,
  rtaWishHasRequirements,
  rtaWishIsActive,
  rtaWishMainSummary,
  rtaWishSetSummary,
  rtaWishStatusOf,
  type RtaUnitWish,
  type RtaWishMiss,
  type RtaWishPlanOptions,
  type RtaWishPlanResult,
  type RtaWishSavedPlan,
  type RtaWishSpeedChainConfig,
  type RtaWishStatus,
  type RtaWishUnitResult,
} from "../lib/rtaWish";
import { scoreOf } from "../lib/optimizer";
import { RtaDeckNewModal } from "./RtaDeckNewModal";
import { RtaWishForm } from "./RtaWishForm";
import { FocusEditor } from "./FocusEditor";
import { MonsterDetailModal } from "./MonsterDetail";
import { TEAM_ROLE_LABELS, type TeamRole } from "../lib/teamOptimizer";
import { baseStats, defaultBonus, effectiveSetCounts, setSummary, statsForRunes } from "../lib/stats";
import type { Account, Artifact, Monster, Rune, Stats, Unit } from "../lib/types";
import { MonsterPickerModal, sortMonsterEntries, type MonsterEntry } from "./MonsterPicker";
import { SwcSamplePanel } from "./SwcSamplePanel";
import {
  ArtifactCard,
  Modal,
  MonsterIcon,
  MonsterPanel,
  NumberInput,
  RuneBoard,
  RuneCard,
  TickBadge,
  fmt,
} from "./ui";

const FOUR_SETS = RUNE_SETS.filter((s) => s.pieces === 4);
const TWO_SETS = RUNE_SETS.filter((s) => s.pieces === 2 && s.id !== 25 && s.id !== 99);
const ROLE_OPTIONS: TeamRole[] = ["speed", "booster", "dps", "tank", "support", "free"];
const OBJECTIVE_LABEL: Record<string, string> = Object.fromEntries(
  RTA_DECK_OBJECTIVES.map((o) => [o.value, o.label]),
);
const WISH_STATUS_LABEL: Record<RtaWishStatus, string> = {
  ok: "達成",
  partial: "部分達成",
  impossible: "做不到",
};

/** 計算結果排序用：戰鬥速度的速度建築加成固定 15% */
const WISH_SORT_TOWER_SPD = 15;
type WishSortKey = "default" | "spd" | "hp" | "atk" | "def" | "cr" | "cd" | "acc" | "res";
const WISH_SORT_OPTIONS: { value: WishSortKey; label: string }[] = [
  { value: "default", label: "預設（計算順序）" },
  { value: "spd", label: "速度" },
  { value: "hp", label: "體力" },
  { value: "atk", label: "攻擊" },
  { value: "def", label: "防禦" },
  { value: "cr", label: "暴擊率" },
  { value: "cd", label: "暴擊傷害" },
  { value: "acc", label: "效果命中" },
  { value: "res", label: "效果抵抗" },
];

function wishMissText(miss: RtaWishMiss): string {
  if (miss.type === "min") {
    return `${RTA_WISH_STAT_LABEL[miss.key]}差 ${fmt(Math.max(0, miss.required - miss.actual))}（實際 ${fmt(miss.actual)} / 需要 ${fmt(miss.required)}）`;
  }
  if (miss.type === "sub") return `缺少必備副屬性：${RTA_WISH_STAT_LABEL[miss.key]}`;
  return miss.detail;
}

function formatSavedPlanTime(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function wishConditionTitle(wish: RtaUnitWish): string {
  const subs = Object.entries(wish.subWeights)
    .filter(([, value]) => (value ?? 0) > 0)
    .map(([key, value]) => `${RTA_WISH_STAT_LABEL[key as keyof typeof RTA_WISH_STAT_LABEL]} ${value}`)
    .join("、");
  const mins = Object.entries(wish.min)
    .filter(([, value]) => (value ?? 0) > 0)
    .map(([key, value]) => `${RTA_WISH_STAT_LABEL[key as keyof typeof RTA_WISH_STAT_LABEL]} ${fmt(value as number)}`)
    .join("、");
  return `套裝：${rtaWishSetSummary(wish)}\n主屬性：${rtaWishMainSummary(wish)}\n副屬性權重：${subs || "未設定"}\n面板下限：${mins || "未設定"}`;
}
const MIN_LABEL: Record<StatKey, string> = {
  hp: "體力",
  atk: "攻擊",
  def: "防禦",
  spd: "面板速度",
  cr: "暴率",
  cd: "暴傷",
  res: "抵抗",
  acc: "命中",
};

const BUDGETS = {
  fast: { label: "快速", pool: 10, topK: 12, nodes: 600_000 },
  standard: { label: "標準", pool: 12, topK: 20, nodes: 1_500_000 },
  full: { label: "完整", pool: 15, topK: 32, nodes: 3_000_000 },
} as const;
type BudgetKey = keyof typeof BUDGETS;

/** 組合表格一頁顯示幾組 */
const COMBO_PAGE_SIZE = 20;
/** 一次要產生幾組組合 */
const COMBO_PLAN_COUNTS = [20, 60, 100] as const;
/** 上次配符的組合最多保存幾組（避免 localStorage 爆掉） */
const MAX_STORED_COMBOS = 100;
const COMBO_STORAGE_SUFFIX = ":combos";

/** 讀取上次配符的組合（同一個瀏覽器／存檔） */
function loadStoredCombos(key: string): { plans: RtaComboPlan[]; index: number } | null {
  if (!key || typeof localStorage === "undefined") return null;
  try {
    const text = localStorage.getItem(key);
    if (!text) return null;
    const raw = JSON.parse(text) as { plans?: unknown; index?: unknown };
    if (!Array.isArray(raw.plans)) return null;
    const plans = raw.plans
      .filter((p): p is RtaComboPlan => !!p && typeof p === "object" && Array.isArray((p as RtaComboPlan).members))
      .slice(0, MAX_STORED_COMBOS);
    if (plans.length === 0) return null;
    const index = Math.max(0, Math.min(plans.length - 1, Number(raw.index) || 0));
    return { plans, index };
  } catch {
    return null;
  }
}

/** 保存上次配符的組合；太大時從後面砍半，確保還寫得進去 */
function saveStoredCombos(key: string, plans: RtaComboPlan[], index: number): void {
  if (!key || typeof localStorage === "undefined") return;
  try {
    let list = plans.slice(0, MAX_STORED_COMBOS);
    let at = Math.max(0, Math.min(list.length - 1, index));
    let text = JSON.stringify({ plans: list, index: at });
    while (text.length > 1_500_000 && list.length > 10) {
      list = list.slice(0, Math.ceil(list.length / 2));
      at = Math.max(0, Math.min(list.length - 1, at));
      text = JSON.stringify({ plans: list, index: at });
    }
    localStorage.setItem(key, text);
  } catch {
    /* 容量不足時忽略；下次配符會再試 */
  }
}

function clearStoredCombos(key: string): void {
  if (!key || typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
}

/** 組合表格可排序的成員欄位 */
type ComboMemberStat = "panelSpd" | "spd" | "hp" | "atk" | "def" | "cr" | "cd" | "acc" | "res" | "eff";
/** 排序 key：整組分數，或某隻魔靈的某個欄位 */
type ComboSortKey = "score" | "focus" | "eff" | "spd" | `slot:${string}:${ComboMemberStat}`;
interface ComboSortState {
  key: ComboSortKey;
  dir: "asc" | "desc";
}

/** 表格成員欄位（表頭顯示順序與取值都靠這份） */
const COMBO_MEMBER_COLUMNS: { key: ComboMemberStat; label: string }[] = [
  { key: "panelSpd", label: "面板速度" },
  { key: "spd", label: "戰鬥速度" },
  { key: "hp", label: "HP" },
  { key: "atk", label: "ATK" },
  { key: "def", label: "DEF" },
  { key: "cr", label: "暴率" },
  { key: "cd", label: "暴傷" },
  { key: "acc", label: "命中" },
  { key: "res", label: "抵抗" },
  { key: "eff", label: "效率" },
];

const setsOf = (runes: Rune[]) => {
  const counts: Record<number, number> = {};
  for (const r of runes) counts[r.set] = (counts[r.set] ?? 0) + 1;
  return effectiveSetCounts(counts);
};

const setLabel = (id: number) => SET_BY_ID[id]?.name ?? `套裝${id}`;

/** 2 / 4 / 6 主屬性清單（只保留實際會用到的選項，避免下拉太長） */
const mainOptionsOf = (n: 2 | 4 | 6) => RTA_MAIN_OPTIONS[n];

/** 依速度順序取出實際要配符的格子（速度串接的排前面） */
function planSlots(deck: RtaDeckState): RtaDeckSlot[] {
  return orderedSlots(deck).filter((s) => s.unitId != null);
}

/** 依速度順序的顯示用資料 */
function speedRows(deck: RtaDeckState) {
  return orderedSlots(deck).filter((s) => s.unitId != null && s.inOrder);
}

/** 戰鬥速度面板的速度來源：目前 RTA 配裝 / 上次配符結果 */
type SpeedSource = "current" | "planned";

interface BattleSpeedRow {
  unit: Unit;
  monster: Monster;
  baseSpd: number;
  /** 符文 + 套裝的附加速度（計算值，不含手動調整） */
  runeAddSpd: number;
  /** 面板附加速度的手動調整值 */
  panelAdjust: number;
  /** 符文 + 套裝的附加速度（含手動調整；基礎 + 附加 = 面板速度） */
  addSpd: number;
  /** 基礎 + 附加（遊戲面板速度） */
  panelSpd: number;
  /** 這隻實際套用的速度隊長 %（可能因為屬性不符為 0） */
  leaderPct: number;
  /** 模擬用的速度建築 % */
  towerPct: number;
  /** 戰鬥速度（含建築與隊長，不含手動調整） */
  battleSpd: number;
  /** 加上手動調整後的戰鬥速度（面板顯示 / 排序用） */
  finalSpd: number;
  /** 手動調整值 */
  adjust: number;
  /** 對應的面板速度（把手動調整一起算進去，不含建築與隊長） */
  finalPanelSpd: number;
  /** 這組速度是來自目前配裝、上次配符結果，或完全沒有符文 */
  source: "current" | "planned" | "none";
}

interface RtaDeckProps {
  /** 從 RTA 最愛帶入常用魔靈池 */
  favorites: number[];
}

export function RtaDeckPanel({ favorites }: RtaDeckProps) {
  const account = useStore((s) => s.account);
  const authUser = useAuth((s) => s.user);
  const settings = useStore((s) => s.settings);
  const grind = settings.bonus.grind;
  const lockedSet = useMemo(() => new Set(settings.lockedRunes), [settings.lockedRunes]);
  const excludedSet = useMemo(() => new Set(settings.excludedRunes), [settings.excludedRunes]);
  const toggleRuneFlag = useStore((s) => s.toggleRuneFlag);
  const setRuneFlag = useStore((s) => s.setRuneFlag);
  const equipRtaLoadoutAction = useStore((s) => s.equipRtaLoadout);
  const notify = useStore((s) => s.notify);

  const storageKey = useMemo(() => {
    const key = accountGameKey(account);
    return key ? `${RTA_DECK_STORAGE_PREFIX}${key}` : "";
  }, [account]);
  /** 雲端同步用的存檔識別（例如 id:36607） */
  const syncKey = storageKey ? storageKey.slice(RTA_DECK_STORAGE_PREFIX.length) : "";

  const [library, setLibrary] = useState<RtaDeckLibrary>(() => createEmptyRtaDeckLibrary());
  const libraryRef = useRef<RtaDeckLibrary>(library);
  libraryRef.current = library;
  const loadedKey = useRef("");
  const skipSave = useRef(true);
  /** 已經成功讀過雲端清單的 storageKey（避免還沒讀完就先把本機資料蓋上雲端） */
  const [remoteReadyKey, setRemoteReadyKey] = useState("");
  const [deckNameEditing, setDeckNameEditing] = useState(false);
  const [deckNameDraft, setDeckNameDraft] = useState("");
  /** 復原（Undo）歷史：每次本機操作前先存一份整個 Deck 清單快照（最多 25 步） */
  const historyRef = useRef<{ label: string; library: RtaDeckLibrary }[]>([]);
  const [undoDepth, setUndoDepth] = useState(0);
  const [lastUndoLabel, setLastUndoLabel] = useState("");
  /** 復原後遞增，讓暫存摘要／視窗狀態跟著重設 */
  const [restoreTick, setRestoreTick] = useState(0);

  const activeEntry = activeRtaDeckEntry(library);
  const deck: RtaDeckState = activeEntry ? activeEntry.deck : createEmptyDeck();
  const activeDeckId = activeEntry ? activeEntry.id : "";

  /** 直接替換清單（載入、同步、復原用，不新增 undo 紀錄） */
  const replaceLibrary = (next: RtaDeckLibrary) => {
    libraryRef.current = next;
    setLibrary(next);
  };

  const clearUndoHistory = () => {
    historyRef.current = [];
    setUndoDepth(0);
    setLastUndoLabel("");
  };

  /** 所有本機修改都走這裡：先存快照再更新；undo = false 時只更新（例如載入存檔／雲端同步） */
  const changeLibrary = (
    updater: (prev: RtaDeckLibrary) => RtaDeckLibrary,
    opts: { undo?: boolean; label?: string } = {},
  ): RtaDeckLibrary => {
    const prev = libraryRef.current;
    const next = updater(prev);
    if (next === prev) return prev;
    if (opts.undo !== false) {
      const label = opts.label ?? "編輯 RTA Deck";
      historyRef.current = [...historyRef.current.slice(-24), { label, library: prev }];
      setUndoDepth(historyRef.current.length);
      setLastUndoLabel(label);
    }
    libraryRef.current = next;
    setLibrary(next);
    return next;
  };

  /** 更新目前選中的 Deck（保持其他 Deck 不變）；外部用法與原本的 setDeck 相同 */
  const setDeck = (
    updater: RtaDeckState | ((prev: RtaDeckState) => RtaDeckState),
    label = "編輯 RTA Deck",
  ) => {
    changeLibrary(
      (prev) => {
        const entry = prev.decks.find((d) => d.id === prev.activeId) ?? prev.decks[0];
        if (!entry) return prev;
        const nextDeck =
          typeof updater === "function" ? (updater as (p: RtaDeckState) => RtaDeckState)(entry.deck) : updater;
        if (nextDeck === entry.deck) return prev;
        return {
          ...prev,
          decks: prev.decks.map((d) =>
            d.id === entry.id ? { ...d, deck: nextDeck, updatedAt: Date.now() } : d,
          ),
        };
      },
      { undo: true, label },
    );
  };

  // 帳號切換時重新載入該存檔的 RTA Deck 清單；同一個存檔的資料才不會混在一起
  useEffect(() => {
    if (!storageKey) {
      loadedKey.current = "";
      replaceLibrary(createEmptyRtaDeckLibrary());
      skipSave.current = true;
      clearUndoHistory();
      return;
    }
    loadedKey.current = storageKey;
    replaceLibrary(loadRtaDeckLibrary(storageKey));
    skipSave.current = true;
    clearUndoHistory();
  }, [storageKey]);

  useEffect(() => {
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    if (loadedKey.current) saveRtaDeckLibrary(loadedKey.current, library);
  }, [library]);

  // 其他分頁新增 / 改名 / 切換 Deck 時同步更新這個分頁，避免舊分頁之後把新 Deck 蓋掉
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    const watchKey = `${storageKey}${RTA_DECK_LIBRARY_SUFFIX}`;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== watchKey || !loadedKey.current) return;
      skipSave.current = true;
      replaceLibrary(loadRtaDeckLibrary(loadedKey.current));
      clearUndoHistory();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey]);

  // 登入後從雲端拉取這個存檔的 RTA Deck 清單並合併（讓另一台電腦／瀏覽器新增或改名的 Deck 同步出現）
  useEffect(() => {
    if (!storageKey || !syncKey || !authUser?.id) {
      setRemoteReadyKey("");
      return;
    }
    let cancelled = false;
    const targetKey = storageKey;
    setRemoteReadyKey("");
    void (async () => {
      try {
        const remote = await pullRtaDeckLibrary(syncKey);
        if (cancelled || loadedKey.current !== targetKey) return;
        if (remote) {
          const prev = libraryRef.current;
          const merged = mergeRtaDeckLibraries(prev, remote);
          if (JSON.stringify(merged) !== JSON.stringify(prev)) {
            replaceLibrary(merged);
            clearUndoHistory();
          }
        }
        setRemoteReadyKey(targetKey);
      } catch {
        // 未登入 / 離線 / 後端暫時不可用：維持只用本機資料，不覆蓋雲端
        if (!cancelled) setRemoteReadyKey("");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey, syncKey, authUser?.id]);

  // 成功讀過雲端後，RTA Deck 清單有變動就延遲備份回雲端
  useEffect(() => {
    if (!syncKey || !authUser?.id || !loadedKey.current || remoteReadyKey !== storageKey) return;
    const timer = window.setTimeout(() => {
      void pushRtaDeckLibrary(syncKey, library).catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [library, syncKey, authUser?.id, remoteReadyKey, storageKey]);

  const update = (fn: (prev: RtaDeckState) => RtaDeckState, label = "編輯 RTA Deck") => {
    // 設定一改，舊的組合就不再對應目前的條件；先清掉避免誤用
    setCombos([]);
    setComboIndex(0);
    setComboPage(0);
    if (comboStorageKey) clearStoredCombos(comboStorageKey);
    setDeck((prev) => ({ ...fn(prev), updatedAt: Date.now() }), label);
  };

  /** 復原上一步本機操作（新增／移除魔靈、改名、新增 Deck、配裝格變更…） */
  const undo = () => {
    const stack = historyRef.current;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    historyRef.current = stack.slice(0, -1);
    setUndoDepth(historyRef.current.length);
    setLastUndoLabel(historyRef.current[historyRef.current.length - 1]?.label ?? "");
    setCombos([]);
    setComboIndex(0);
    setComboPage(0);
    if (comboStorageKey) clearStoredCombos(comboStorageKey);
    replaceLibrary(entry.library);
    setRestoreTick((n) => n + 1);
    notify(`已復原：${entry.label}`);
  };

  // Ctrl+Z / Cmd+Z 也可復原（焦點在輸入框內時保留瀏覽器原本的復原行為）
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "z" || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      }
      if (historyRef.current.length === 0) return;
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify]);

  const unitMap = useMemo(() => new Map((account?.units ?? []).map((u) => [u.id, u])), [account]);
  const runeMap = useMemo(() => new Map((account?.runes ?? []).map((r) => [r.id, r])), [account]);
  const artifactMap = useMemo(() => new Map((account?.artifacts ?? []).map((a) => [a.id, a])), [account]);
  const usageIndex = useMemo(() => buildUsageIndex(account), [account]);

  /**
   * 這顆符文「目前」實際裝在誰身上。
   * 不能用配符結果的目標魔靈，否則會變成每一顆都寫成配給目標。
   */
  const runeOwnerLabel = useMemo(() => {
    const map = new Map<number, string>();
    if (!account) return map;
    for (const unit of account.units) {
      for (const runeId of unit.runes) map.set(runeId, unitLabel(unit));
    }
    for (const [rawUnitId, loadout] of Object.entries(account.rta?.loadouts ?? {})) {
      const unitId = Number(rawUnitId);
      const unit = unitMap.get(unitId);
      const label = unit ? unitLabel(unit) : `#${unitId}`;
      for (const runeId of loadout.runes ?? []) {
        const current = map.get(runeId);
        map.set(runeId, current ? `${current} / RTA: ${label}` : `RTA: ${label}`);
      }
    }
    return map;
  }, [account, unitMap]);

  const ownerOfRune = (rune: Rune): string => {
    const mapped = runeOwnerLabel.get(rune.id);
    if (mapped) return mapped;
    const unit = rune.occupied ? unitMap.get(rune.occupied) : undefined;
    return unit ? unitLabel(unit) : "未裝備";
  };
  const usageOfRune = (rune: Rune) => usageIndex.runes.get(rune.id) ?? { deck: false, rta: false };

  const unitOf = (id: number | null | undefined): Unit | undefined => (id == null ? undefined : unitMap.get(id));
  const monsterOfUnit = (unit: Unit | undefined) => (unit ? MONSTER_MAP.get(unit.master) : undefined);
  const labelOf = (unit: Unit | undefined) => (unit ? unitLabel(unit) : "未選擇");

  const clampPct = (v: number) => Math.max(0, Math.min(50, Math.round(Number(v) || 0)));

  /** 指定的速度隊長（常用魔靈池的 unit id）；有指定時依隊長技的屬性 / 內容判斷誰吃得到 */
  const leaderUnit = unitOf(deck.leaderUnitId);
  const leaderMonster = monsterOfUnit(leaderUnit);
  const leaderSkill = leaderMonster ? spdLeaderSkill(leaderMonster.id) : null;
  /** 真的有對應隊長技資料、可以依屬性判斷的隊長；否則退回手動 % */
  const activeLeaderUnitId = deck.leaderUnitId && leaderMonster && leaderSkill ? deck.leaderUnitId : null;

  const leaderPctFor = (monster: Monster): number => {
    if (!deck.leaderOn) return 0;
    if (activeLeaderUnitId) {
      if (!leaderSkill) return 0;
      return spdLeaderApplies(leaderSkill, monster.el, "arena") ? leaderSkill.p : 0;
    }
    return clampPct(deck.leaderPct);
  };

  /** 計算戰鬥速度用的 RTA 基準：只有符文 / 套裝，建築與隊長另外加 */
  const rtaPanelBonus = useMemo(
    () =>
      defaultBonus({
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
        grind,
      }),
    [grind],
  );

  /**
   * 單一魔靈的戰鬥速度（常用魔靈池的排序依據）。
   * source = planned 時用上次配符結果的符文；否則用目前 RTA 配裝。
   * 面板速度 = 基礎 + 符文 / 套裝；戰鬥速度再加速度建築與速度隊長。
   */
  const battleSpeedOfUnit = (unit: Unit, source: SpeedSource, towerPct = 0): BattleSpeedRow | null => {
    const monster = monsterOfUnit(unit);
    if (!monster) return null;
    // 同一隻魔靈可能同時在多個配裝格；取有配符結果的那一格
    const plannedSlot = deck.slots.find((s) => s.unitId === unit.id && deck.results[s.id]);
    const planned = plannedSlot ? deck.results[plannedSlot.id] : undefined;
    const current = account?.rta?.loadouts?.[unit.id];
    const usePlanned = source === "planned" && !!planned;
    const ids = usePlanned ? planned.runeIds : current?.runes ?? [];
    const runes = ids.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r);
    // 神器目前沿用這隻魔靈的 RTA 神器（一鍵配符也是用同一組當種子）
    const artifacts = (current?.artifacts ?? [])
      .map((id) => artifactMap.get(id))
      .filter((a): a is Artifact => !!a);
    const base = baseStats(monster, unit.stars, unit.level);
    const runePanelSpd = statsForRunes(base, runes, rtaPanelBonus, true, false, artifacts).spd;
    // 面板附加速度的手動調整：直接加在「符文＋套裝」上，面板 / 戰鬥速度都會跟著重算
    const panelAdjust = Math.round(deck.panelSpdAdjust?.[unit.id] ?? 0);
    const panelSpd = Math.max(1, runePanelSpd + panelAdjust);
    const theTower = clampPct(towerPct);
    const leaderPct = leaderPctFor(monster);
    const battleSpd = panelSpd + Math.ceil((base.spd * (theTower + leaderPct)) / 100);
    const adjust = Math.round(deck.speedAdjust[unit.id] ?? 0);
    return {
      unit,
      monster,
      baseSpd: base.spd,
      runeAddSpd: runePanelSpd - base.spd,
      panelAdjust,
      addSpd: panelSpd - base.spd,
      panelSpd,
      leaderPct,
      towerPct: theTower,
      battleSpd,
      finalSpd: Math.max(1, battleSpd + adjust),
      adjust,
      finalPanelSpd: Math.max(1, panelSpd + adjust),
      source: usePlanned ? "planned" : runes.length > 0 ? "current" : "none",
    };
  };

  /** 配裝格目前的速度（有配符結果就用結果，否則用目前 RTA 配裝；不計建築與手動調整） */
  const rtaSpeedOf = (slot: RtaDeckSlot): BattleSpeedRow | null => {
    const unit = unitOf(slot.unitId);
    if (!unit) return null;
    return battleSpeedOfUnit(unit, deck.results[slot.id] ? "planned" : "current", 0);
  };

  /** RTA 目前配裝（點開魔靈看符文 / 神器） */
  const [detailUnitId, setDetailUnitId] = useState<number | null>(null);
  /** 複數排除：開啟後點魔靈圖示是多選，再一次排除牠們目前裝備的符文 */
  const [bulkExclude, setBulkExclude] = useState(false);
  const [bulkPicked, setBulkPicked] = useState<Set<number>>(() => new Set());

  /** 這隻目前裝備的符文：RTA 配裝優先，沒有 RTA 配裝才用一般配裝 */
  const equippedRunesOf = (unitId: number): number[] => {
    const rta = account?.rta?.loadouts?.[unitId]?.runes ?? [];
    if (rta.length > 0) return rta;
    return unitMap.get(unitId)?.runes ?? [];
  };

  const toggleBulkPick = (unitId: number) => {
    setBulkPicked((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const excludePickedRunes = () => {
    const ids = new Set<number>();
    let hit = 0;
    for (const unitId of bulkPicked) {
      const runes = equippedRunesOf(unitId).filter((id) => runeMap.has(id));
      if (runes.length > 0) hit++;
      for (const id of runes) ids.add(id);
    }
    if (ids.size === 0) return notify("所選魔靈目前沒有可排除的符文", "err");
    setRuneFlag("excluded", [...ids], true);
    notify(`已排除 ${hit} 隻魔靈身上的 ${ids.size} 顆符文，之後配符不會使用`);
    setBulkPicked(new Set());
    setBulkExclude(false);
  };
  const detail = useMemo(() => {
    if (!account || detailUnitId == null) return null;
    const unit = unitMap.get(detailUnitId);
    const monster = monsterOfUnit(unit);
    if (!unit || !monster) return null;
    return { view: rtaView(account, unit, monster, leaderPctFor(monster), grind), monster, unit };
    // leaderPctFor 的結果由下面列出的狀態決定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, detailUnitId, unitMap, deck.leaderOn, deck.leaderPct, deck.leaderUnitId, deck.pool, grind]);

  /** 魔靈挑選器 */
  const [poolPicker, setPoolPicker] = useState(false);
  const [pickerSlotId, setPickerSlotId] = useState<string | null>(null);
  const [openSlots, setOpenSlots] = useState<Set<string>>(() => new Set());
  const [resultSlotId, setResultSlotId] = useState<string | null>(null);
  const [budgetKey, setBudgetKey] = useState<BudgetKey>("standard");
  const budget = BUDGETS[budgetKey];
  /** 配符組合：一次產生多組（符文不重複＋速度差），用表格列出 */
  const [combos, setCombos] = useState<RtaComboPlan[]>([]);
  const [comboIndex, setComboIndex] = useState(0);
  const [comboSort, setComboSort] = useState<ComboSortState>({ key: "score", dir: "desc" });
  const [comboPage, setComboPage] = useState(0);
  /** 點表格列打開的符文配置視窗（存 plan.index） */
  const [comboDetailId, setComboDetailId] = useState<number | null>(null);
  /** 一次要產生幾組組合 */
  const [planCount, setPlanCount] = useState<number>(60);

  /** 目前帳號＋目前 Deck 的組合儲存位置（重新整理 / 開新分頁後還能看上次結果） */
  const comboStorageKey = storageKey && activeDeckId ? `${storageKey}:${activeDeckId}${COMBO_STORAGE_SUFFIX}` : "";
  // 換帳號（存檔）或換 Deck 時換成該 Deck 上次的組合；沒有就清空，避免顯示到別的 Deck 的符文
  useEffect(() => {
    const saved = comboStorageKey ? loadStoredCombos(comboStorageKey) : null;
    setCombos(saved?.plans ?? []);
    setComboIndex(saved?.index ?? 0);
    setComboPage(0);
  }, [comboStorageKey]);
  /** 戰鬥速度面板要顯示目前 RTA 配裝，還是上次配符結果 */
  const [speedSource, setSpeedSource] = useState<SpeedSource>("current");
  /** RTA Deck 的分頁：自己的配裝 / SWC 支援魔靈樣本 */
  const [deckView, setDeckView] = useState<"mine" | "swc">("mine");
  /**
   * 正在編輯哪一隻的戰鬥速度。編輯時凍結牠的排序值，
   * 避免輸入「2」的瞬間就跳到隊尾、輸入框跟著跑。
   */
  const [speedEdit, setSpeedEdit] = useState<{ unitId: number; key: number } | null>(null);

  // ── 新增 RTA Deck / 配裝條件 / 計算 ──
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  /** 點魔靈圖示後的視窗分頁：配裝條件 or 目前 RTA 配置 */
  const [wishTab, setWishTab] = useState<"wish" | "current">("wish");
  const [wishPlan, setWishPlan] = useState<RtaWishPlanResult | null>(null);
  /** 目前顯示的 wishPlan 是從已儲存結果打開的（null = 剛計算完的最新結果） */
  const [wishViewedSavedId, setWishViewedSavedId] = useState<string | null>(null);
  const [wishError, setWishError] = useState<string | null>(null);
  const [wishRunning, setWishRunning] = useState(false);
  /** 正在編輯個別速度限制的速度鏈魔靈（unit id；null = 沒打開） */
  const [wishChainLimitEditId, setWishChainLimitEditId] = useState<number | null>(null);
  /** 配裝條件計算結果的排序（速度可選面板速度／戰鬥速度；戰鬥速度可選速度隊長、建築固定 +15%） */
  const [wishSortKey, setWishSortKey] = useState<WishSortKey>("default");
  const [wishSortDir, setWishSortDir] = useState<"desc" | "asc">("desc");
  const [wishSpeedSortMode, setWishSpeedSortMode] = useState<"panel" | "battle">("panel");
  const [wishSortLeaderId, setWishSortLeaderId] = useState<number | null>(null);
  /** 結果表點開的符文視窗（unit id） */
  const [wishRuneUnitId, setWishRuneUnitId] = useState<number | null>(null);

  // ── 核心 30 隻快配（暴走／絕望 4 件＋意志 2 件）──
  /** HP／攻／防／暴傷可低於目前的比例（0 = 不可降） */
  const [core30Tol, setCore30Tol] = useState(0);
  const [core30, setCore30] = useState<RtaCore30Result | null>(null);
  /** unit id → 配裝格 id（點表格列可開該格的新符文配置） */
  const [core30Slots, setCore30Slots] = useState<Record<number, string>>({});
  const [core30Error, setCore30Error] = useState<string | null>(null);
  const [core30Running, setCore30Running] = useState(false);
  /** 快配前的 RTA Deck 設定與被改到的 RTA 配裝（可復原） */
  const [core30Backup, setCore30Backup] = useState<RtaDeckState | null>(null);
  const [core30LoadoutBackup, setCore30LoadoutBackup] = useState<{ unitId: number; runeIds: number[] }[]>([]);
  const CORE30_STAT_ORDER: RtaCore30StatKey[] = ["spd", "hp", "atk", "def", "cr", "cd", "acc", "res"];
  const core30Totals = useMemo(() => {
    if (!core30) return null;
    return CORE30_STAT_ORDER.map((key) => ({
      key,
      label: RTA_CORE30_STAT_LABEL[key],
      delta: core30.units.reduce((sum, unit) => sum + (unit.stats[key] - unit.before[key]), 0),
    }));
  }, [core30]);
  // 換存檔或切換 Deck 時清掉上一個 Deck 的暫存摘要與視窗狀態
  useEffect(() => {
    setCore30(null);
    setCore30Slots({});
    setCore30Error(null);
    setCore30Backup(null);
    setCore30LoadoutBackup([]);
    setWishPlan(null);
    setWishViewedSavedId(null);
    setWishError(null);
    setWishRuneUnitId(null);
    setWishRunning(false);
    setWishChainLimitEditId(null);
    setWishSortKey("default");
    setWishSortDir("desc");
    setWishSpeedSortMode("panel");
    setWishSortLeaderId(null);
    setDetailUnitId(null);
    setNewDeckOpen(false);
    setDeckNameEditing(false);
    setDeckNameDraft("");
  }, [storageKey, activeDeckId, restoreTick]);

  /** 可以當速度隊長的魔靈：常用魔靈池＋配裝格（有隊長技資料的） */
  const leaderOptions = (() => {
    const ids = [...deck.pool];
    for (const slot of deck.slots) {
      if (slot.unitId != null && !ids.includes(slot.unitId)) ids.push(slot.unitId);
    }
    return ids.flatMap((unitId) => {
      const unit = unitOf(unitId);
      const monster = monsterOfUnit(unit);
      const skill = monster ? spdLeaderSkill(monster.id) : null;
      if (!unit || !monster || !skill) return [];
      return [{ unitId, label: unitLabel(unit), skill }];
    });
  })();

  const setLeaderUnit = (value: string) => {
    if (!value) {
      update((prev) => ({ ...prev, leaderOn: false, leaderUnitId: null }));
      return;
    }
    if (value === "__manual") {
      update((prev) => ({ ...prev, leaderOn: true, leaderUnitId: null }));
      return;
    }
    const unitId = Number(value);
    const unit = unitOf(unitId);
    const monster = monsterOfUnit(unit);
    const skill = monster ? spdLeaderSkill(monster.id) : null;
    if (!unit || !skill) return;
    update((prev) => ({ ...prev, leaderOn: true, leaderUnitId: unitId, leaderPct: skill.p }));
  };

  const setManualLeaderPct = (value: number) => {
    update((prev) => ({ ...prev, leaderOn: true, leaderUnitId: null, leaderPct: value }));
  };

  const allEntries = useMemo<MonsterEntry[]>(() => {
    if (!account) return [];
    return sortMonsterEntries(
      account.units
        .map((u) => ({ unit: u, monster: MONSTER_MAP.get(u.master) }))
        .filter((x): x is { unit: Unit; monster: NonNullable<ReturnType<typeof MONSTER_MAP.get>> } => !!x.monster)
        .map(({ unit, monster }) => ({
          key: String(unit.id),
          monster,
          meta: `${unit.stars}★ Lv.${unit.level} · ${unitLabel(unit)}`,
          title: `${monster.name} · ${ELEMENTS[monster.el as 1]?.name ?? ""} · ${unit.stars}★ Lv.${unit.level}`,
          disabled: deck.pool.includes(unit.id),
        })),
    );
  }, [account, deck.pool]);

  const poolEntries = useMemo<MonsterEntry[]>(() => {
    const entries: MonsterEntry[] = [];
    for (const id of deck.pool) {
      const unit = unitMap.get(id);
      const monster = monsterOfUnit(unit);
      if (!unit || !monster) continue;
      entries.push({
        key: String(unit.id),
        monster,
        meta: `${unit.stars}★ Lv.${unit.level} · ${unitLabel(unit)}`,
        title: `${unitLabel(unit)} · ${monster.name} · 基礎速度 ${monster.spd}`,
        disabled: deck.slots.some((s) => s.unitId === unit.id),
      });
    }
    return entries;
  }, [deck.pool, deck.slots, unitMap]);

  const toggleSlotOpen = (id: string) =>
    setOpenSlots((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addPoolUnit = (unitId: number) => {
    const unit = unitMap.get(unitId);
    if (!unit) return;
    update(
      (prev) => {
        if (prev.pool.includes(unitId)) return prev;
        if (prev.pool.length >= RTA_POOL_MAX) {
          notify(`常用魔靈最多 ${RTA_POOL_MAX} 隻`, "err");
          return prev;
        }
        return { ...prev, pool: [...prev.pool, unitId] };
      },
      `加入 ${unitLabel(unit)} 到 RTA 池`,
    );
  };

  const addFavoritePool = () => {
    const ids = favorites.filter((id) => unitMap.has(id) && !deck.pool.includes(id));
    if (ids.length === 0) return notify("RTA 最愛已經全部在常用魔靈池裡");
    const room = Math.max(0, RTA_POOL_MAX - deck.pool.length);
    update(
      (prev) => {
        const left = RTA_POOL_MAX - prev.pool.length;
        return { ...prev, pool: [...prev.pool, ...ids.slice(0, Math.max(0, left))] };
      },
      `加入 ${Math.min(ids.length, room)} 隻 RTA 最愛到 RTA 池`,
    );
    notify(`已加入 ${Math.min(ids.length, room)} 隻 RTA 最愛`);
  };

  const removePoolUnit = (unitId: number) => {
    const unit = unitMap.get(unitId);
    update((prev) => removePoolUnits(prev, [unitId]), `從 RTA 池移除 ${unit ? unitLabel(unit) : "魔靈"}`);
  };

  /** 常用魔靈池裡已經不在遊戲 RTA 最愛中的魔靈（可一鍵清除） */
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const stalePoolIds = useMemo(
    () => deck.pool.filter((id) => !favoriteSet.has(id)),
    [deck.pool, favoriteSet],
  );

  const clearStalePool = () => {
    if (stalePoolIds.length === 0) return notify("常用魔靈池沒有不在 RTA 最愛的魔靈");
    update((prev) => removePoolUnits(prev, stalePoolIds), `一鍵清除 ${stalePoolIds.length} 隻不在最愛的魔靈`);
    notify(`已一鍵清除 ${stalePoolIds.length} 隻不在 RTA 最愛的魔靈`);
  };

  const addSlot = (unitId: number | null = null) => {
    if (deck.slots.length >= RTA_SLOTS_MAX) {
      notify(`RTA Deck 最多 ${RTA_SLOTS_MAX} 格`, "err");
      return;
    }
    if (unitId != null && deck.slots.some((s) => s.unitId === unitId)) {
      notify("這隻魔靈已經在配裝格裡", "err");
      return;
    }
    const slot = createDeckSlot(unitId);
    update(
      (prev) => ({
        ...prev,
        slots: [...prev.slots, slot],
        speedOrder: [...prev.speedOrder, slot.id],
        results: { ...prev.results },
      }),
      "新增配裝格",
    );
    setOpenSlots((prev) => new Set(prev).add(slot.id));
  };

  const updateSlot = (id: string, patch: Partial<RtaDeckSlot>) => {
    update((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const setSlotUnit = (id: string, unitId: number | null) => {
    if (unitId != null) {
      if (!deck.pool.includes(unitId)) return notify("請先把魔靈加入常用魔靈池", "err");
      if (deck.slots.some((s) => s.id !== id && s.unitId === unitId)) return notify("這隻魔靈已經在別的配裝格裡", "err");
    }
    updateSlot(id, { unitId });
  };

  const removeSlot = (id: string) => {
    update((prev) => removeSlotFromDeck(prev, id));
    setOpenSlots((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const setRole = (slot: RtaDeckSlot, role: TeamRole) => {
    updateSlot(slot.id, applyRoleDefaults(slot, role));
  };

  const setMain = (slot: RtaDeckSlot, n: 2 | 4 | 6, index: 0 | 1, value: number) => {
    const cur = [slot.mains[n]?.[0] ?? 0, slot.mains[n]?.[1] ?? 0];
    cur[index] = value;
    const next = [...new Set(cur.filter((v) => v > 0))].slice(0, 2);
    updateSlot(slot.id, { mains: { ...slot.mains, [n]: next } });
  };

  const setMin = (slot: RtaDeckSlot, key: StatKey, value: number) => {
    const min = { ...slot.min };
    if (value > 0) min[key] = value;
    else delete min[key];
    updateSlot(slot.id, { min });
  };

  const moveInOrder = (id: string, delta: number) => {
    update((prev) => {
      const order = [...prev.speedOrder];
      const at = order.indexOf(id);
      const to = Math.max(0, Math.min(order.length - 1, at + delta));
      if (at < 0 || at === to) return prev;
      order.splice(at, 1);
      order.splice(to, 0, id);
      return { ...prev, speedOrder: order };
    });
  };

  const orderByCurrentSpeed = () => {
    if (!account) return;
    const configured = deck.slots.filter((s) => s.unitId != null);
    const speedOf = (slot: RtaDeckSlot) => rtaSpeedOf(slot)?.battleSpd ?? 0;
    const sorted = [...configured].sort((a, b) => speedOf(b) - speedOf(a));
    const rest = deck.slots.filter((s) => s.unitId == null).map((s) => s.id);
    update((prev) => ({ ...prev, speedOrder: [...sorted.map((s) => s.id), ...rest] }));
    notify("已依目前速度重新排序");
  };

  /** 進行中的配符 */
  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef(0);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<RtaDeckPlanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  const configured = planSlots(deck);
  const readyMembers = configured.filter((s) => s.unitId != null);
  const speedChain = speedRows(deck);

  /** 建立引擎用的成員資料（焦點屬性、焦點優先次序與配符優先次序一起帶入） */
  const buildMembers = (): RtaDeckPlanMember[] => {
    if (!account) return [];
    const chainIds = new Set(speedChain.map((s) => s.id));
    const members: RtaDeckPlanMember[] = configured.map((slot) => {
      const unit = unitOf(slot.unitId);
      const monster = monsterOfUnit(unit);
      if (!unit || !monster) throw new Error("配裝格參照到不存在的魔靈");
      return {
        slotId: slot.id,
        unitId: unit.id,
        master: unit.master,
        label: unitLabel(unit),
        base: baseStats(monster, unit.stars, unit.level),
        role: slot.role,
        sets: deckSlotSets(slot),
        mains: deckSlotMains(slot),
        min: { ...slot.min },
        weight: slot.weight,
        gap: slot.gap,
        speedChain: chainIds.has(slot.id),
        // 這隻實際吃到的速度隊長 %（Element 隊長技只套用到同屬性）
        leaderPct: leaderPctFor(monster),
        objective: deck.objective,
        focus: slot.focus.map((f) => ({ ...f })),
        priority: slot.priority,
        // 目前遊戲中的 RTA 配裝：搜尋失敗時可直接沿用（並把神器固定值計入）
        seedRunes: account.rta?.loadouts?.[unit.id]?.runes ?? [],
        seedArtifacts: (account.rta?.loadouts?.[unit.id]?.artifacts ?? [])
          .map((id) => artifactMap.get(id))
          .filter((a): a is Artifact => !!a),
      };
    });
    // 把速度串接的成員排前面，其餘接在後面且不受速度差限制
    members.sort((a, b) => Number(b.speedChain) - Number(a.speedChain));
    return members;
  };

  /**
   * RTA 只吃符文 / 套裝 / 神器與速度隊長；Buff、公會技能與其他建築都不計。
   * 速度建築 % 由「常用魔靈池」的設定決定（預設 0；要模擬 15% 就填 15），
   * 會計入表格的戰鬥速度，但面板速度與數值下限仍以面板為準。
   */
  const rtaBonus = {
    ...settings.bonus,
    towerSpd: Math.max(0, Math.min(50, Math.round(deck.towerSpd || 0))),
    towerAtk: 0,
    towerHp: 0,
    towerDef: 0,
    towerCd: 0,
    elementAtk: 0,
    guildAtk: 0,
    guildHp: 0,
    guildDef: 0,
    guildCd: 0,
    buffSpd: 0,
    useGuild: false,
    useElementTower: false,
    grind: true,
  };

  const resultsOfPlan = (plan: RtaComboPlan): Record<string, RtaDeckResult> => {
    const out: Record<string, RtaDeckResult> = {};
    for (const m of plan.members) {
      out[m.slotId] = {
        slotId: m.slotId,
        runeIds: m.runeIds,
        stats: m.stats,
        ehp: m.ehp,
        score: m.score,
        eff: m.eff,
        focusFit: m.focusFit,
        objective: m.objective,
        notes: m.notes,
      };
    }
    return out;
  };

  /** 套用某一組組合：下方每個配裝格、速度面板與明細都會跟著換 */
  const applyCombo = (plan: RtaComboPlan) => {
    const at = combos.findIndex((p) => p.index === plan.index);
    setComboIndex(at >= 0 ? at : 0);
    saveStoredCombos(comboStorageKey, combos, at >= 0 ? at : 0);
    setDeck((prev) => ({ ...prev, results: { ...prev.results, ...resultsOfPlan(plan) }, updatedAt: Date.now() }), "套用配符組合");
    // 也把這組記成每隻魔靈的 RTA 配裝（本機模擬）：符文頁會顯示 RTA 標記，
    // RTA 排行、目前配裝明細與下一次配符的種子都會跟著更新。
    let equipped = 0;
    for (const m of plan.members) equipped += equipRtaLoadoutAction(m.unitId, m.runeIds);
    if (equipped > 0) {
      notify(`已套用這組，並設為 ${plan.members.length} 隻魔靈的 RTA 配裝（只影響本工具）`);
    }
  };

  const runPlan = () => {
    if (!account) return notify("請先匯入存檔", "err");
    if (configured.length === 0) return notify("請先新增配裝格並選擇魔靈", "err");
    const missing = deck.slots.filter((s) => s.unitId == null);
    if (missing.length > 0) {
      // 空白格不影響配符，但提醒使用者還有格子沒選魔靈
      notify(`有 ${missing.length} 個空白格不會參與配符`);
    }
    const members = buildMembers();
    const useCombos = members.length <= 8;
    if (!useCombos) {
      notify(`超過 8 隻時改用逐隻配符（組合表格只保留 1 組），需要多組組合請減少同時配符的魔靈。`);
    }

    const baseReq = {
      members,
      runes: account.runes,
      bonus: rtaBonus,
      leaderPct: deck.leaderOn ? Math.max(0, Math.min(50, deck.leaderPct)) : 0,
      gapMode: deck.gapMode,
      pool: budget.pool,
      topK: budget.topK,
      maxNodes: budget.nodes,
      excludeRunes: settings.excludedRunes,
      lockedRunes: settings.lockedRunes,
    };

    workerRef.current?.terminate();
    let worker: Worker;
    try {
      // 兩個 worker 都用靜態 URL，Vite 才能把它們一起打包
      worker = useCombos
        ? new Worker(new URL("../lib/rtaCombo.worker.ts", import.meta.url), { type: "module" })
        : new Worker(new URL("../lib/rtaDeck.worker.ts", import.meta.url), { type: "module" });
    } catch {
      return setError("瀏覽器無法啟動配符運算模組，請重新整理或改用 Chrome / Edge。");
    }
    workerRef.current = worker;
    const id = ++runIdRef.current;
    setRunning(true);
    setError(null);
    setCombos([]);
    setComboIndex(0);
    setComboPage(0);
    setProgress({ index: 0, total: members.length, slotId: "", label: "準備中…" });

    const timer = window.setTimeout(() => {
      if (workerRef.current !== worker) return;
      worker.terminate();
      workerRef.current = null;
      setRunning(false);
      setError("配符超過 3 分鐘，已停止。請改用「快速」預算、降低組合數或減少配裝格。");
    }, 180_000);

    const done = () => {
      window.clearTimeout(timer);
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
    };

    worker.onmessage = (e: MessageEvent<{
      id: number;
      progress?: RtaDeckPlanProgress;
      out?: RtaDeckPlanOutcome | import("../lib/rtaCombo").RtaComboOutcome;
      error?: string;
    }>) => {
      if (e.data.id !== id) return;
      if (e.data.progress) setProgress(e.data.progress);
      if (e.data.error) {
        done();
        setRunning(false);
        setError(e.data.error);
        return;
      }
      if (!e.data.out) return;
      done();
      setRunning(false);
      const out = e.data.out;
      if (!out.ok) {
        setError(out.error);
        return;
      }
      if ("plans" in out) {
        const plans = out.plans;
        if (plans.length === 0) {
          setError("這次沒有產生任何組合。請確認配裝格已選魔靈，或把數值下限 / 速度差放寬後再試。");
          return;
        }
        setCombos(plans);
        setComboIndex(0);
        setComboPage(0);
        saveStoredCombos(comboStorageKey, plans, 0);
        const first = plans[0];
        if (first) {
          setDeck((prev) => ({ ...prev, results: { ...prev.results, ...resultsOfPlan(first) }, updatedAt: Date.now() }), "套用配符結果");
        }
        if (out.notes.length > 0) notify(out.notes.join(" "));
        if (out.truncated) notify("搜尋達到節點上限，結果可能不是最佳；可改用「完整」預算或減少組合數。");
        notify(
          `RTA 配符完成：${plans.length} 組組合（${members.length} 隻，${Math.round(out.ms / 100) / 10} 秒）`,
        );
        return;
      }
      // 逐隻模式（超過 8 隻）
      const results: Record<string, RtaDeckResult> = { ...deck.results };
      for (const m of out.members) {
        results[m.slotId] = {
          slotId: m.slotId,
          runeIds: m.runeIds,
          stats: m.stats,
          ehp: m.ehp,
          score: m.score,
          eff: m.eff,
          focusFit: m.focusFit,
          objective: m.objective,
          notes: m.notes,
        };
      }
      setDeck((prev) => ({ ...prev, results, updatedAt: Date.now() }), "套用配符結果");
      const single: RtaComboPlan = {
        index: 1,
        members: out.members,
        score: 0,
        focusFit:
          out.members.length > 0
            ? Math.round((out.members.reduce((s, m) => s + m.focusFit, 0) / out.members.length) * 10) / 10
            : 0,
        totalEff:
          out.members.length > 0
            ? Math.round((out.members.reduce((s, m) => s + m.eff, 0) / out.members.length) * 10) / 10
            : 0,
        gaps: [],
        gapsOk: true,
        notes: [],
      };
      setCombos([single]);
      saveStoredCombos(comboStorageKey, [single], 0);
      notify(`RTA Deck 配符完成：${out.members.length} 隻（${Math.round(out.ms / 100) / 10} 秒）`);
    };
    worker.onerror = (ev) => {
      console.error("rta deck worker error", ev);
      done();
      setRunning(false);
      setError("配符運算模組載入失敗（可能是網站剛更新）。請按 Ctrl + F5 重新整理後再試。");
    };
    if (useCombos) {
      const req: RtaComboRequest = { ...baseReq, maxPlans: planCount };
      worker.postMessage({ id, req });
    } else {
      const req: RtaDeckPlanRequest = baseReq;
      worker.postMessage({ id, req });
    }
  };

  const cancelPlan = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
  };

  if (!account) return <div className="empty">尚未匯入存檔</div>;

  const deckTabs = (
    <div className="tabs rta-page-tabs" style={{ marginBottom: 12 }}>
      <button type="button" className={`tab ${deckView === "mine" ? "active" : ""}`} onClick={() => setDeckView("mine")}>
        <Swords size={13} /> 我的 RTA Deck
      </button>
      <button type="button" className={`tab ${deckView === "swc" ? "active" : ""}`} onClick={() => setDeckView("swc")}>
        <Crown size={13} /> SWC sample
      </button>
    </div>
  );

  if (deckView === "swc") {
    return (
      <div className="col rta-deck" style={{ gap: 14 }}>
        {deckTabs}
        <SwcSamplePanel />
      </div>
    );
  }

  const gapIssues = speedGapIssues(
    speedChain
      .map((slot) => ({
        slotId: slot.id,
        label: labelOf(unitOf(slot.unitId)),
        spd: rtaSpeedOf(slot)?.battleSpd ?? 0,
        gap: slot.gap,
      }))
      .filter((row) => row.spd > 0),
    deck.gapMode,
  );

  const detailResult = resultSlotId ? deck.results[resultSlotId] : undefined;
  const detailResultSlot = resultSlotId ? deck.slots.find((s) => s.id === resultSlotId) : undefined;
  const detailResultUnit = detailResultSlot ? unitOf(detailResultSlot.unitId) : undefined;
  const detailResultRunes = detailResult
    ? detailResult.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r)
    : [];
  const detailResultSpeed = detailResultSlot ? rtaSpeedOf(detailResultSlot)?.battleSpd ?? 0 : 0;

  // 已配好的整體水準：平均符文效率 / 平均評分 / 平均速度
  const doneRows = deck.slots
    .filter((slot) => slot.unitId != null && deck.results[slot.id])
    .map((slot) => ({ slot, result: deck.results[slot.id], unit: unitOf(slot.unitId) }));
  const avgOf = (pick: (r: RtaDeckResult) => number) =>
    doneRows.length > 0 ? doneRows.reduce((sum, row) => sum + pick(row.result), 0) / doneRows.length : 0;
  const avgEff = avgOf((r) => r.eff);
  const avgScore = avgOf((r) => r.score);
  const avgSpd =
    doneRows.length > 0
      ? doneRows.reduce((sum, row) => sum + (rtaSpeedOf(row.slot)?.battleSpd ?? 0), 0) / doneRows.length
      : 0;
  const usedRunes = new Set(doneRows.flatMap((row) => row.result.runeIds)).size;
  const ranked = [...doneRows].sort((a, b) => b.result.eff - a.result.eff);
  const bestRow = ranked[0];
  const worstRow = ranked.length > 1 ? ranked[ranked.length - 1] : undefined;

  /** 常用魔靈池的戰鬥速度：依最終戰鬥速度由快到慢排序 */
  const poolRows = deck.pool
    .flatMap((unitId) => {
      const unit = unitOf(unitId);
      const row = unit ? battleSpeedOfUnit(unit, speedSource, deck.towerSpd) : null;
      return row ? [row] : [];
    })
    .sort((a, b) => {
      // 編輯中的那一隻維持原本位置，其餘照最終速度排序
      const key = (row: BattleSpeedRow) =>
        speedEdit && speedEdit.unitId === row.unit.id ? speedEdit.key : row.finalSpd;
      return (
        key(b) - key(a) ||
        b.baseSpd - a.baseSpd ||
        labelOf(a.unit).localeCompare(labelOf(b.unit))
      );
    });
  const manualSpeedCount = poolRows.filter((row) => row.adjust !== 0).length;
  const manualPanelCount = poolRows.filter((row) => row.panelAdjust !== 0).length;
  /** 明細視窗用的即時速度（改面板附加速度時會跟著重算） */
  const detailSpeed = detail ? battleSpeedOfUnit(detail.unit, speedSource, deck.towerSpd) : null;
  const detailSpeedRank = detail ? poolRows.findIndex((r) => r.unit.id === detail.unit.id) + 1 : 0;

  /** 每隻魔靈的配裝條件（舊版存檔可能沒有這個欄位，預設空物件） */
  const wishes = deck.wishes ?? {};
  /** 目前常用魔靈池中「啟用且有設定條件」的數量（給計算按鈕顯示） */
  const configuredWishCount = poolRows.filter((row) => rtaWishIsActive(wishes[row.unit.id])).length;
  /** 這個 RTA Deck 已儲存的計算結果（最新在前） */
  const savedWishPlans = deck.wishSavedPlans ?? [];
  /** 目前畫面顯示的是哪一筆已儲存結果（null = 剛算完的最新結果） */
  const viewedSavedWishPlan =
    wishViewedSavedId != null ? savedWishPlans.find((p) => p.id === wishViewedSavedId) ?? null : null;
  /** 結果表格／看符文視窗顯示的配裝條件：已儲存結果用當時的快照，新計算用目前設定 */
  const viewedWishes = viewedSavedWishPlan ? viewedSavedWishPlan.wishes : wishes;

  // ── 速度鏈條件（戰鬥速度；計入速度隊長與建築）──
  const wishChainCfg: RtaWishSpeedChainConfig = deck.wishSpeedChain ?? createEmptyRtaWishSpeedChain();
  const wishChainUnitLimits = wishChainCfg.unitLimits ?? {};
  const activeWishIds = poolRows.filter((row) => rtaWishIsActive(wishes[row.unit.id])).map((row) => row.unit.id);
  const storedWishOrder = wishChainCfg.order ?? [];
  const excludedChainSet = new Set(wishChainCfg.excluded ?? []);
  /** 有參與計算、且沒有被指定排除在速度鏈外的魔靈（依池順序） */
  const chainCandidateIds = activeWishIds.filter((id) => !excludedChainSet.has(id));
  const wishChainOrderIds = [
    ...storedWishOrder.filter((id) => chainCandidateIds.includes(id)),
    ...chainCandidateIds.filter((id) => !storedWishOrder.includes(id)),
  ];
  /** 已設定配裝條件但被移出速度鏈的魔靈（可在下方按一下重新加入） */
  const excludedChainActiveIds = activeWishIds.filter((id) => excludedChainSet.has(id));
  const wishChainLastId = wishChainOrderIds.length > 0 ? wishChainOrderIds[wishChainOrderIds.length - 1] : null;
  const wishChainLastUnit = wishChainLastId != null ? unitOf(wishChainLastId) : undefined;
  const wishChainLastMonster = monsterOfUnit(wishChainLastUnit);
  const wishChainLastBaseSpd =
    wishChainLastUnit && wishChainLastMonster
      ? baseStats(wishChainLastMonster, wishChainLastUnit.stars, wishChainLastUnit.level).spd
      : 0;
  const wishChainLastBonus =
    wishChainLastUnit && wishChainLastMonster
      ? Math.ceil(
          (wishChainLastBaseSpd * (Math.max(0, deck.towerSpd) + leaderPctFor(wishChainLastMonster))) / 100,
        )
      : 0;
  const wishChainLastPanelMin =
    wishChainCfg.anchorValue > 0
      ? wishChainCfg.anchorMode === "bonus"
        ? wishChainLastBaseSpd + wishChainCfg.anchorValue
        : wishChainCfg.anchorValue
      : 0;
  const wishChainLastBattleMin = wishChainLastPanelMin > 0 ? wishChainLastPanelMin + wishChainLastBonus : 0;
  const wishBattleBonusOf = (unit: Unit, monster: Monster): number =>
    Math.ceil(
      (baseStats(monster, unit.stars, unit.level).spd *
        (Math.max(0, deck.towerSpd) + leaderPctFor(monster))) /
        100,
    );
  const wishResultUnit: RtaWishUnitResult | null =
    wishRuneUnitId != null ? wishPlan?.units.find((u) => u.unitId === wishRuneUnitId) ?? null : null;
  const wishResultRunes: Rune[] = wishResultUnit
    ? wishResultUnit.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r)
    : [];
  /** 條件配符結果的小視窗：用和「預設隊面板」相同的魔靈面板顯示（圖示、星級、等級、基礎＋加成、魔礦效果） */
  const wishResultUnitInfo = wishResultUnit ? unitOf(wishResultUnit.unitId) : undefined;
  const wishResultMonster = wishResultUnit
    ? monsterOfUnit(wishResultUnitInfo) ?? MONSTER_MAP.get(wishResultUnit.master)
    : undefined;
  const wishResultBase = wishResultMonster
    ? baseStats(wishResultMonster, wishResultUnitInfo?.stars ?? 6, wishResultUnitInfo?.level ?? 40)
    : undefined;
  const wishResultStats: Stats | null = wishResultUnit?.stats
    ? { ...wishResultUnit.stats, panelSpd: wishResultUnit.stats.spd, ehp: 0, tick: 0 }
    : null;
  /** 求解時使用的神器（RTA 配裝的神器） */
  const wishResultArtifacts: Artifact[] = wishResultUnit
    ? (account?.rta?.loadouts?.[wishResultUnit.unitId]?.artifacts ?? [])
        .map((id) => artifactMap.get(id))
        .filter((a): a is Artifact => !!a)
    : [];

  // ── 計算結果排序（速度可選面板速度／戰鬥速度；戰鬥速度＝面板＋ceil(基礎 ×（建築 15%＋隊長技%）/100)）──
  const wishSortLeaderOptions = (() => {
    const map = new Map<number, { unitId: number; label: string; skill: SpdLeaderSkill }>();
    for (const opt of leaderOptions) map.set(opt.unitId, opt);
    if (wishPlan) {
      for (const u of wishPlan.units) {
        if (map.has(u.unitId)) continue;
        const unit = unitOf(u.unitId);
        const monster = monsterOfUnit(unit) ?? MONSTER_MAP.get(u.master);
        const skill = monster ? spdLeaderSkill(monster.id) : null;
        if (monster && skill) map.set(u.unitId, { unitId: u.unitId, label: unit ? unitLabel(unit) : u.name, skill });
      }
    }
    return [...map.values()];
  })();
  const wishSortLeaderSkill =
    wishSortLeaderId != null ? wishSortLeaderOptions.find((o) => o.unitId === wishSortLeaderId)?.skill ?? null : null;
  /** 排序用的戰鬥速度（速度建築固定 +15%，速度隊長技只套用到符合範圍的魔靈） */
  const wishBattleSpeedForSort = (unit: RtaWishUnitResult): number | null => {
    if (!unit.stats) return null;
    const info = unitOf(unit.unitId);
    const monster = monsterOfUnit(info) ?? MONSTER_MAP.get(unit.master);
    if (!monster) return unit.stats.spd;
    const baseSpd = baseStats(monster, info?.stars ?? 6, info?.level ?? 40).spd;
    const leaderPct =
      wishSortLeaderSkill && spdLeaderApplies(wishSortLeaderSkill, monster.el, "arena") ? wishSortLeaderSkill.p : 0;
    const bonus = Math.ceil((baseSpd * (WISH_SORT_TOWER_SPD + leaderPct)) / 100);
    return unit.stats.spd + bonus;
  };
  const sortedWishUnits = (() => {
    if (!wishPlan) return [] as RtaWishUnitResult[];
    if (wishSortKey === "default") return wishPlan.units;
    const dir = wishSortDir === "desc" ? -1 : 1;
    const valueOf = (unit: RtaWishUnitResult): number | null => {
      if (!unit.stats) return null;
      if (wishSortKey === "spd") {
        return wishSpeedSortMode === "battle" ? wishBattleSpeedForSort(unit) : unit.stats.spd;
      }
      return unit.stats[wishSortKey];
    };
    return wishPlan.units
      .map((unit, index) => ({ unit, index, value: valueOf(unit) }))
      .sort((a, b) => {
        if (a.value == null && b.value == null) return a.index - b.index;
        if (a.value == null) return 1;
        if (b.value == null) return -1;
        const diff = (a.value - b.value) * dir;
        return diff !== 0 ? diff : a.index - b.index;
      })
      .map((x) => x.unit);
  })();

  /**
   * 配符組合表格：每一列 = 一組「所有魔靈同時配好、符文不重複」的組合。
   * 表格欄位依目前配裝格（速度順序）排列。
   */
  const comboSlots = orderedSlots(deck).filter((slot) => slot.unitId != null);
  const comboRows = combos
    .map((plan) => {
      const bySlot = new Map(plan.members.map((m) => [m.slotId, m]));
      const cells = comboSlots.map((slot) => {
        const unit = unitOf(slot.unitId);
        const monster = monsterOfUnit(unit);
        const m = bySlot.get(slot.id);
        const runes = m ? m.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r) : [];
        return { slot, unit, monster, member: m, runes, sets: setsOf(runes) };
      });
      return { plan, cells };
    })
    .filter((row) => row.cells.some((c) => !!c.member));

  const comboValue = (row: (typeof comboRows)[number]): number => {
    const key = comboSort.key;
    if (key === "focus") return row.plan.focusFit;
    if (key === "eff") return row.plan.totalEff;
    if (key === "spd") return Math.max(0, ...row.plan.members.map((m) => m.stats.spd));
    if (key === "score") return row.plan.score;
    // slot:<slotId>:<欄位>：沒有這隻的結果時排在最後
    const [, slotId, stat] = key.split(":");
    const cell = row.cells.find((c) => c.slot.id === slotId);
    const m = cell?.member;
    if (!m) return Number.NEGATIVE_INFINITY;
    if (stat === "eff") return m.eff;
    if (stat === "panelSpd") return m.stats.panelSpd ?? m.stats.spd;
    return m.stats[stat as "spd" | "hp" | "atk" | "def" | "cr" | "cd" | "acc" | "res"];
  };
  const comboRowsShown = [...comboRows].sort((a, b) => {
    const d = comboValue(a) - comboValue(b);
    return comboSort.dir === "asc" ? d : -d;
  });
  /** 點表頭排序；再點同一欄切換高→低 / 低→高 */
  const toggleComboSort = (key: ComboSortKey) => {
    setComboSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" },
    );
    setComboPage(0);
  };
  const comboSortMark = (key: ComboSortKey) =>
    comboSort.key === key ? (comboSort.dir === "desc" ? " ▼" : " ▲") : "";
  const comboDetailPlan = comboDetailId == null ? undefined : combos.find((p) => p.index === comboDetailId);
  const comboDetailCells = comboDetailPlan
    ? comboSlots.flatMap((slot) => {
        const m = comboDetailPlan.members.find((x) => x.slotId === slot.id);
        const unit = unitOf(slot.unitId);
        const monster = monsterOfUnit(unit);
        const runes = m ? m.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r) : [];
        return [{ slot, unit, monster, member: m, runes, sets: setsOf(runes) }];
      })
    : [];
  const comboPageCount = Math.max(1, Math.ceil(comboRowsShown.length / COMBO_PAGE_SIZE));
  const comboPageSafe = Math.min(comboPage, comboPageCount - 1);
  const comboPageStart = comboPageSafe * COMBO_PAGE_SIZE;
  const comboPageRows = comboRowsShown.slice(comboPageStart, comboPageStart + COMBO_PAGE_SIZE);
  const activeCombo = combos[comboIndex];
  const activeComboIds = new Set(activeCombo?.members.flatMap((m) => m.runeIds) ?? []);
  /** 目前套用的組合在「表格顯示順序」中的第幾組（1 起算） */
  const activeComboShown = activeCombo
    ? comboRowsShown.findIndex((r) => r.plan.index === activeCombo.index) + 1
    : 0;

  const leaderDesc =
    !deck.leaderOn
      ? "未計速度隊長"
      : activeLeaderUnitId && leaderUnit && leaderSkill
        ? `${unitLabel(leaderUnit)} · +${leaderSkill.p}% ${SPD_AREA_LABEL[leaderSkill.a] ?? ""}`
        : `手動 +${clampPct(deck.leaderPct)}%（套用到所有魔靈）`;

  const setPoolSpeed = (row: BattleSpeedRow, value: number) => {
    const delta = Math.round(value - row.battleSpd);
    // 第一次修改就凍結這隻的排序值，避免輸入「1」的瞬間跳到隊尾、輸入框跟著跑
    setSpeedEdit((prev) => prev ?? { unitId: row.unit.id, key: row.finalSpd });
    update((prev) => {
      const speedAdjust = { ...prev.speedAdjust };
      if (delta === 0) delete speedAdjust[row.unit.id];
      else speedAdjust[row.unit.id] = delta;
      return { ...prev, speedAdjust };
    });
  };

  /**
   * 修改面板附加速度（符文＋套裝）。存的是與計算值的差異，
   * 面板速度 / 戰鬥速度 / 常用魔靈池排序都會立即重算。
   */
  const setPoolPanelSpeed = (row: BattleSpeedRow, value: number) => {
    const delta = Math.round(value - row.runeAddSpd);
    update((prev) => {
      const panelSpdAdjust = { ...prev.panelSpdAdjust };
      if (delta === 0) delete panelSpdAdjust[row.unit.id];
      else panelSpdAdjust[row.unit.id] = delta;
      return { ...prev, panelSpdAdjust };
    });
  };

  const resetManualSpeeds = () => {
    update((prev) => ({ ...prev, speedAdjust: {}, panelSpdAdjust: {} }));
    notify("已清除所有手動戰鬥速度與面板附加速度");
  };

  /** 把常用魔靈池目前的戰鬥速度順序套用到配符用的速度串接（只取有在配裝格裡的） */
  const applyPoolOrder = () => {
    const slotByUnit = new Map(
      deck.slots.filter((s) => s.unitId != null).map((s) => [s.unitId as number, s.id]),
    );
    const ids = poolRows.flatMap((row) => {
      const id = slotByUnit.get(row.unit.id);
      return id ? [id] : [];
    });
    if (ids.length === 0) return notify("戰鬥速度順序中的魔靈都還沒加入配裝格", "err");
    const rest = deck.slots.filter((slot) => !ids.includes(slot.id)).map((slot) => slot.id);
    update((prev) => ({
      ...prev,
      speedOrder: [...ids, ...rest],
      slots: prev.slots.map((slot) => (ids.includes(slot.id) ? { ...slot, inOrder: true } : slot)),
    }));
    notify(`已依戰鬥速度套用 ${ids.length} 隻的速度順序`);
  };

  /**
   * 核心 30 隻快配：自動挑出「暴走／絕望 4 件＋意志 2 件」的魔靈，
   * 以目前配裝為模板同時配符，並把結果套用到下方配裝格與 RTA 模擬配裝。
   */
  const runCore30 = () => {
    if (!account) return;
    setCore30Running(true);
    setCore30Error(null);
    try {
      const result = optimizeRtaCore30(account, MONSTER_MAP, { tolerance: core30Tol });
      const prevLoadouts = result.units.map((item) => ({
        unitId: item.unitId,
        runeIds: [...(account.rta?.loadouts?.[item.unitId]?.runes ?? [])],
      }));
      const newSlots: RtaDeckSlot[] = [];
      const results: Record<string, RtaDeckResult> = {};
      const slotByUnit: Record<number, string> = {};
      for (const item of result.units) {
        const unit = unitOf(item.unitId);
        const monster = monsterOfUnit(unit);
        if (!unit || !monster) continue;
        const dps = item.before.cr >= 70 || item.before.cd >= 100;
        const role: TeamRole = dps ? "dps" : item.before.acc >= 60 ? "support" : item.before.def >= 1500 ? "tank" : "support";
        const slot = createDeckSlot(unit.id, role);
        slot.set4 = item.fourSet;
        slot.set2 = 15;
        slot.set2b = 0;
        slot.set2c = 0;
        slot.mains = { 2: [item.mains[2]], 4: [item.mains[4]], 6: [item.mains[6]] };
        slot.min = {};
        slot.focus = [];
        slot.priority = 0;
        slot.gap = 0;
        slot.inOrder = true;
        const runes = item.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r);
        const artifacts = (account.rta?.loadouts?.[unit.id]?.artifacts ?? [])
          .map((id) => artifactMap.get(id))
          .filter((a): a is Artifact => !!a);
        const stats = statsForRunes(baseStats(monster, unit.stars, unit.level), runes, rtaPanelBonus, true, false, artifacts);
        const eff = runes.length > 0 ? runes.reduce((sum, r) => sum + r.eff, 0) / runes.length : 0;
        results[slot.id] = {
          slotId: slot.id,
          runeIds: [...item.runeIds],
          stats,
          ehp: stats.ehp,
          score: scoreOf(stats),
          eff,
          focusFit: 0,
          objective: "eff",
          notes: [],
        };
        newSlots.push(slot);
        slotByUnit[unit.id] = slot.id;
      }
      if (newSlots.length === 0) throw new Error("找不到可配符的核心魔靈");
      // 記成 RTA 模擬配裝（與「套用這組」相同，只影響本工具，不會改寫遊戲存檔）
      for (const item of result.units) equipRtaLoadoutAction(item.unitId, item.runeIds);
      const coreIds = new Set(result.units.map((item) => item.unitId));
      const pool = [...result.units.map((item) => item.unitId), ...deck.pool.filter((id) => !coreIds.has(id))].slice(0, RTA_POOL_MAX);
      setCore30Backup((prev) => prev ?? deck);
      setCore30LoadoutBackup((prev) => (prev.length > 0 ? prev : prevLoadouts));
      setCombos([]);
      setComboIndex(0);
      setComboPage(0);
      if (comboStorageKey) clearStoredCombos(comboStorageKey);
      setDeck((prev) => ({
        ...prev,
        pool,
        slots: newSlots,
        speedOrder: newSlots.map((slot) => slot.id),
        results,
        speedAdjust: {},
        panelSpdAdjust: {},
        gapMode: "at-least",
        updatedAt: Date.now(),
      }), "核心 30 隻快配");
      setCore30(result);
      setCore30Slots(slotByUnit);
      setSpeedSource("planned");
      notify(
        `核心 ${result.selectedCount} 隻已配好：換 ${result.runesChanged} 顆（${result.unitsChanged} 隻），加權分數 +${result.qualityGain.toFixed(1)}`,
      );
    } catch (e) {
      setCore30Error((e as Error)?.message || String(e));
    } finally {
      setCore30Running(false);
    }
  };

  const restoreCore30Backup = () => {
    if (!core30Backup) return;
    for (const item of core30LoadoutBackup) equipRtaLoadoutAction(item.unitId, item.runeIds);
    setDeck(core30Backup, "復原核心 30 隻快配前設定");
    setCore30Backup(null);
    setCore30LoadoutBackup([]);
    setCore30(null);
    setCore30Slots({});
    setCore30Error(null);
    notify("已復原快配前的 RTA Deck 設定與 RTA 配裝（本工具模擬）");
  };

  /** 點魔靈圖示：開啟「配裝條件 / 目前 RTA 配置」分頁視窗 */
  const openUnitDetail = (unitId: number) => {
    setDetailUnitId(unitId);
    setWishTab("wish");
  };

  const saveWish = (unitId: number, cleaned: RtaUnitWish) => {
    const unit = unitOf(unitId);
    update((prev) => ({ ...prev, wishes: { ...(prev.wishes ?? {}), [unitId]: cleaned } }));
    setWishPlan(null);
    setWishViewedSavedId(null);
    setWishError(null);
    setDetailUnitId(null);
    notify(`已儲存 ${unit ? unitLabel(unit) : "魔靈"} 的配裝條件；按卡片上的「計算」一起檢查所有已設定魔靈`);
  };

  /** 修改速度鏈設定（可 Undo）；設定一改就清掉舊的計算結果 */
  const applySpeedChain = (
    fn: (prev: RtaWishSpeedChainConfig) => RtaWishSpeedChainConfig,
    label: string,
  ) => {
    update(
      (prev) => ({ ...prev, wishSpeedChain: fn(prev.wishSpeedChain ?? createEmptyRtaWishSpeedChain()) }),
      label,
    );
    setWishPlan(null);
    setWishViewedSavedId(null);
    setWishError(null);
  };

  /** 調整速度鏈中某隻魔靈的順序（dir = -1 往前／更快，+1 往後／更慢） */
  const moveWishChainUnit = (index: number, dir: -1 | 1) => {
    const nextIndex = index + dir;
    if (nextIndex < 0 || nextIndex >= wishChainOrderIds.length) return;
    const order = wishChainOrderIds.slice();
    const moved = order[index];
    order[index] = order[nextIndex];
    order[nextIndex] = moved;
    const unit = unitOf(moved);
    applySpeedChain(
      (cfg) => ({ ...cfg, order }),
      `調整速度鏈順序：${unit ? unitLabel(unit) : "魔靈"} ${dir < 0 ? "往前" : "往後"}`,
    );
  };

  /** 把某隻魔靈從速度鏈移除（仍保留配裝條件與參與計算，只是不套用速度鏈條件；可按復原還原） */
  const removeWishChainUnit = (unitId: number) => {
    const unit = unitOf(unitId);
    applySpeedChain(
      (cfg) => ({
        ...cfg,
        order: (cfg.order ?? []).filter((id) => id !== unitId),
        excluded: [...new Set([...(cfg.excluded ?? []), unitId])],
      }),
      `從速度鏈移除 ${unit ? unitLabel(unit) : "魔靈"}`,
    );
    if (wishChainLimitEditId === unitId) setWishChainLimitEditId(null);
  };

  /** 把先前移出速度鏈的魔靈重新加入（排在最後面，可再用 ↑↓ 調整） */
  const includeWishChainUnit = (unitId: number) => {
    const unit = unitOf(unitId);
    applySpeedChain(
      (cfg) => ({
        ...cfg,
        order: [...wishChainOrderIds.filter((id) => id !== unitId), unitId],
        excluded: (cfg.excluded ?? []).filter((id) => id !== unitId),
      }),
      `重新列入速度鏈 ${unit ? unitLabel(unit) : "魔靈"}`,
    );
  };

  /** 把所有已設定魔靈重新列入速度鏈 */
  const restoreAllWishChainUnits = () => {
    applySpeedChain(
      (cfg) => ({ ...cfg, order: [...activeWishIds], excluded: [] }),
      "恢復全部速度鏈魔靈",
    );
  };

  /** 切換最後一隻的速度輸入方式，並換算成等值的另一種數值（面板 ↔ 符文附加 +） */
  const setWishChainAnchorMode = (mode: "panel" | "bonus") => {
    applySpeedChain((cfg) => {
      if (cfg.anchorMode === mode) return cfg;
      let value = cfg.anchorValue;
      if (value > 0) {
        value =
          mode === "bonus"
            ? Math.max(0, Math.round(value - wishChainLastBaseSpd))
            : Math.round(value + wishChainLastBaseSpd);
      }
      return { ...cfg, anchorMode: mode, anchorValue: value };
    }, `切換速度鏈下限輸入方式為${mode === "bonus" ? "符文附加 +" : "面板速度"}`);
  };

  /** 設定／清除速度鏈中某一隻的面板速度下限或上限（0 = 不限） */
  const setWishChainUnitLimit = (
    unitId: number,
    next: { min: number; max: number },
    label = "修改速度鏈的個別速度限制",
  ) => {
    applySpeedChain((cfg) => {
      const limits = { ...(cfg.unitLimits ?? {}) };
      const min = Math.max(0, Math.min(9999, Math.round(next.min) || 0));
      const max = Math.max(0, Math.min(9999, Math.round(next.max) || 0));
      if (min === 0 && max === 0) delete limits[unitId];
      else limits[unitId] = { min, max };
      return { ...cfg, unitLimits: limits };
    }, label);
  };

  const clearWish = (unitId: number) => {
    update((prev) => {
      const next = { ...(prev.wishes ?? {}) };
      delete next[unitId];
      return { ...prev, wishes: next };
    });
    setWishPlan(null);
    setWishViewedSavedId(null);
    setWishError(null);
    notify("已清除這隻魔靈的配裝條件");
  };

  const createNewDeck = (unitIds: number[], requestedName: string) => {
    const ids = unitIds.slice(0, RTA_POOL_MAX).filter((id) => unitMap.has(id));
    if (ids.length === 0) return;
    const now = Date.now();
    const name = sanitizeRtaDeckName(requestedName, `RTA Deck ${library.decks.length + 1}`);
    const fresh: RtaDeckState = {
      ...createEmptyDeck(),
      leaderOn: deck.leaderOn,
      leaderPct: deck.leaderPct,
      leaderUnitId: deck.leaderUnitId && ids.includes(deck.leaderUnitId) ? deck.leaderUnitId : null,
      towerSpd: deck.towerSpd,
      gapMode: deck.gapMode,
      objective: deck.objective,
      pool: ids,
    };
    const id = newRtaDeckId();
    changeLibrary(
      (prev) => ({
        ...prev,
        activeId: id,
        decks: [...prev.decks, { id, name, deck: fresh, createdAt: now, updatedAt: now }],
      }),
      { label: `新增 RTA Deck「${name}」` },
    );
    setNewDeckOpen(false);
    setDeckNameEditing(false);
    setDeckNameDraft("");
    notify(`已新增 RTA Deck「${name}」：${ids.length} 隻魔靈；可在卡片上方切換或改名`);
  };

  const switchDeck = (id: string) => {
    if (!id || id === activeDeckId) return;
    const target = library.decks.find((d) => d.id === id);
    if (!target) return;
    setDeckNameEditing(false);
    setDeckNameDraft("");
    changeLibrary(
      (prev) => (prev.decks.some((d) => d.id === id) ? { ...prev, activeId: id } : prev),
      { label: `切換至 RTA Deck「${target.name}」` },
    );
    notify(`已切換至 RTA Deck「${target.name}」`);
  };

  const startDeckRename = () => {
    setDeckNameDraft(activeEntry?.name ?? "");
    setDeckNameEditing(true);
  };

  const commitDeckRename = () => {
    const fallback = activeEntry?.name ?? "我的 RTA Deck";
    const name = sanitizeRtaDeckName(deckNameDraft, fallback);
    changeLibrary(
      (prev) => ({
        ...prev,
        decks: prev.decks.map((d) => (d.id === prev.activeId ? { ...d, name, updatedAt: Date.now() } : d)),
      }),
      { label: `將 Deck 改名為「${name}」` },
    );
    setDeckNameEditing(false);
    setDeckNameDraft("");
    notify(`已將這個 RTA Deck 改名為「${name}」`);
  };

  const cancelDeckRename = () => {
    setDeckNameEditing(false);
    setDeckNameDraft("");
  };

  const runWishPlan = () => {
    if (!account) return;
    const activeIds = deck.pool.filter((id) => rtaWishIsActive(wishes[id]));
    if (activeIds.length === 0) {
      setWishError("還沒有任何已設定的配裝條件：請先點魔靈圖示，在「配裝條件」分頁設定並儲存。");
      return;
    }
    setWishRunning(true);
    setWishError(null);
    // 速度鏈選項（僅在啟用且有參與計算的魔靈時傳入）
    const speedChain =
      wishChainCfg.enabled && wishChainOrderIds.length > 0
        ? (() => {
            const battleBonus: Record<number, number> = {};
            const unitLimits: Record<number, { min: number; max: number }> = {};
            for (const id of wishChainOrderIds) {
              const unit = unitOf(id);
              const monster = monsterOfUnit(unit);
              if (unit && monster) battleBonus[id] = wishBattleBonusOf(unit, monster);
              const lim = wishChainUnitLimits[id];
              if (lim && (lim.min > 0 || lim.max > 0)) unitLimits[id] = { min: lim.min, max: lim.max };
            }
            return {
              order: wishChainOrderIds,
              gapMin: wishChainCfg.gapMin,
              gapMax: wishChainCfg.gapMax,
              lastPanelMin: wishChainLastPanelMin,
              battleBonus,
              ...(Object.keys(unitLimits).length > 0 ? { unitLimits } : {}),
            };
          })()
        : undefined;
    // 先讓畫面顯示「計算中…」再執行同步求解
    window.setTimeout(() => {
      try {
        const result = planRtaWishes(
          account,
          MONSTER_MAP,
          activeIds,
          wishes,
          speedChain ? { speedChain } : {},
        );
        setWishPlan(result);
        setWishViewedSavedId(null);
        notify(
          `已計算 ${result.configuredCount} 隻：達成 ${result.okCount}、部分 ${result.partialCount}、做不到 ${result.impossibleCount}`,
        );
      } catch (e) {
        setWishError((e as Error)?.message || String(e));
      } finally {
        setWishRunning(false);
      }
    }, 30);
  };

  /** 把目前算完的結果（含當時的配裝條件、速度鏈與每隻符文）存進這個 RTA Deck；本機與雲端同步都會保存 */
  const saveWishPlanResult = () => {
    if (!wishPlan || viewedSavedWishPlan) return;
    const snapshotWishes: Record<number, RtaUnitWish> = {};
    for (const unit of wishPlan.units) {
      const wish = cleanRtaUnitWish(wishes[unit.unitId]);
      if (wish) snapshotWishes[unit.unitId] = wish;
    }
    const id = createRtaWishSavedPlanId();
    const savedAt = Date.now();
    const snapshot = cleanRtaWishSavedPlans([
      { id, savedAt, wishes: snapshotWishes, result: wishPlan },
    ])[0];
    if (!snapshot) {
      setWishError("儲存結果失敗：這筆計算結果的資料不完整，請重新按「計算」後再儲存。");
      return;
    }
    update(
      (prev) => ({
        ...prev,
        wishSavedPlans: [
          snapshot,
          ...(prev.wishSavedPlans ?? []).filter((p) => p.id !== snapshot.id),
        ].slice(0, RTA_WISH_SAVED_PLANS_MAX),
      }),
      "儲存配裝計算結果",
    );
    setWishPlan(snapshot.result);
    setWishViewedSavedId(snapshot.id);
    setWishError(null);
    notify(
      `已儲存計算結果（${snapshot.result.okCount} 達成、${snapshot.result.partialCount} 部分、${snapshot.result.impossibleCount} 做不到）；可在「已儲存的結果」再打開查看`,
    );
  };

  /** 打開之前儲存的計算結果（唯讀快照，不會改動目前的條件） */
  const viewSavedWishPlan = (saved: RtaWishSavedPlan) => {
    setWishPlan(saved.result);
    setWishViewedSavedId(saved.id);
    setWishError(null);
    setWishRuneUnitId(null);
    notify(`已打開儲存的計算結果（${formatSavedPlanTime(saved.savedAt)}）`);
  };

  /** 刪除一筆已儲存的計算結果（可按復原還原） */
  const deleteSavedWishPlan = (id: string) => {
    update(
      (prev) => ({
        ...prev,
        wishSavedPlans: (prev.wishSavedPlans ?? []).filter((p) => p.id !== id),
      }),
      "刪除已儲存的計算結果",
    );
    if (wishViewedSavedId === id) {
      setWishPlan(null);
      setWishViewedSavedId(null);
      setWishRuneUnitId(null);
    }
    notify("已刪除儲存的計算結果（可按「復原」還原）");
  };

  const core30Signed = (value: number) => {
    const rounded = Math.round(value * 10) / 10;
    const text = Math.abs(rounded) >= 1000 ? fmt(rounded) : rounded.toLocaleString("zh-TW", { maximumFractionDigits: 1 });
    return `${rounded > 0 ? "+" : ""}${text}`;
  };

  return (
    <div className="col rta-deck" style={{ gap: 14 }}>
      {deckTabs}
      {/* ── 核心 30 隻快配（暴走／絕望 4 件＋意志 2 件）── */}
      <div className="card rta-core30-card">
        <div className="card-head">
          <div style={{ minWidth: 0 }}>
            <div className="card-title">
              <Sparkles size={14} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
              核心 30 隻快配（暴走／絕望 4 件＋意志 2 件）
            </div>
            <div className="card-sub">
              自動從 RTA 最愛挑出目前配裝剛好是「暴走／絕望 4 件＋意志 2 件」的魔靈（最多 30 隻），只用暴走、絕望、意志符文同時配符。
              套裝、哪個位置是意志、2/4/6 主屬性與目前的速度順序都沿用目前配裝，不改變角色定位；速度、暴率、命中、抵抗不可低於目前。
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="row tiny" style={{ gap: 4 }}>
              <span className="dim">HP／攻／防／暴傷最多降</span>
              <select
                className="select"
                style={{ width: 92 }}
                value={core30Tol}
                onChange={(e) => setCore30Tol(Number(e.target.value))}
                title="體力／攻擊／防禦／暴擊傷害可低於目前的最大比例；速度／暴率／命中／抵抗仍不可低於目前"
              >
                <option value={0}>不可降</option>
                <option value={0.01}>1%</option>
                <option value={0.02}>2%</option>
                <option value={0.03}>3%</option>
                <option value={0.05}>5%</option>
              </select>
            </span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={runCore30}
              disabled={core30Running}
              title="自動挑出核心 30 隻並同時配符，結果會套用到下方配裝格與 RTA 模擬配裝"
            >
              <Sparkles size={13} /> {core30Running ? "配符中…" : "核心 30 隻快配"}
            </button>
            {core30Backup && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={restoreCore30Backup} title="復原按快配前的 RTA Deck 設定與 RTA 模擬配裝">
                <RotateCcw size={11} /> 復原快配前設定
              </button>
            )}
          </div>
        </div>
        <div className="card-pad col" style={{ gap: 8, borderTop: "1px solid var(--line-soft)" }}>
          {core30Error && (
            <div className="rta-deck-error">
              {core30Error}
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCore30Error(null)} style={{ marginLeft: 8 }}>
                關閉
              </button>
            </div>
          )}
          {!core30 ? (
            <div className="tiny dim" style={{ lineHeight: 1.7 }}>
              按「核心 30 隻快配」會直接產生 30 隻配裝並套用到下方配裝格與 RTA 配裝（只影響本工具模擬，不會改寫遊戲存檔）。
              預設所有面板都不低於目前；若想讓程式用一點體力／攻擊／防禦／暴傷換更多速度，可改上方「最多降」比例再按一次。
            </div>
          ) : (
            <>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="chip gold">核心 {core30.selectedCount} 隻</span>
                <span className="chip muted">符文池 {core30.poolSize} 顆</span>
                <span className="chip muted">換 {core30.runesChanged} 顆（{core30.unitsChanged} 隻）</span>
                <span className="chip green">加權分數 +{core30.qualityGain.toFixed(1)}</span>
                <span className="chip muted">允許下降 {Math.round(core30.tolerance * 100)}%</span>
                <span className="chip muted">耗時 {core30.elapsedMs} ms</span>
              </div>
              {core30Totals && (
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className="tiny dim">{core30.selectedCount} 隻總面板變化：</span>
                  {core30Totals.map((item) => (
                    <span key={item.key} className={`chip ${item.delta > 0 ? "green" : item.delta < 0 ? "red" : "muted"}`}>
                      {item.label} {core30Signed(item.delta)}
                      {["cr", "cd", "acc", "res"].includes(item.key) ? "%" : ""}
                    </span>
                  ))}
                </div>
              )}
              {core30.warnings.length > 0 && (
                <div className="tiny gold">
                  {core30.warnings.map((warning, i) => (
                    <div key={i}>⚠ {warning}</div>
                  ))}
                </div>
              )}
              <div className="table-scroll">
                <table className="table rta-core30-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>魔靈</th>
                      <th>套裝</th>
                      <th>主屬性（2 / 4 / 6）</th>
                      <th className="num">速度</th>
                      <th className="num">體力</th>
                      <th className="num">攻擊</th>
                      <th className="num">防禦</th>
                      <th className="num">暴率</th>
                      <th className="num">暴傷</th>
                      <th className="num">命中</th>
                      <th className="num">抵抗</th>
                      <th className="num">換符文</th>
                    </tr>
                  </thead>
                  <tbody>
                    {core30.units.map((unit) => {
                      const slotId = core30Slots[unit.unitId];
                      return (
                        <tr
                          key={unit.unitId}
                          className={slotId ? "rta-core30-row" : undefined}
                          onClick={() => {
                            if (slotId) setResultSlotId(slotId);
                          }}
                          title={slotId ? "點擊查看這隻的新符文配置" : undefined}
                        >
                          <td className="num mono">{unit.speedRank}</td>
                          <td>
                            <span className="row" style={{ gap: 5 }}>
                              <MonsterIcon id={unit.master} size={20} />
                              <b>{unit.name}</b>
                            </span>
                          </td>
                          <td className="tiny">
                            {RTA_CORE30_SET_LABEL[unit.fourSet]}4＋意志2
                          </td>
                          <td className="tiny dim">
                            {[2, 4, 6].map((n) => RTA_CORE30_MAIN_LABEL[unit.mains[n as 2 | 4 | 6]] ?? unit.mains[n as 2 | 4 | 6]).join(" / ")}
                          </td>
                          {CORE30_STAT_ORDER.map((key) => {
                            const before = unit.before[key];
                            const after = unit.stats[key];
                            const delta = after - before;
                            const pct = key === "cr" || key === "cd" || key === "acc" || key === "res";
                            return (
                              <td key={key} className="num mono" title={`目前 ${fmt(before)}${pct ? "%" : ""} → 新 ${fmt(after)}${pct ? "%" : ""}`}>
                                {fmt(after)}
                                {pct ? "%" : ""}
                                {delta !== 0 && (
                                  <span className="tiny" style={{ marginLeft: 3, color: delta > 0 ? "var(--green)" : "var(--red)" }}>
                                    {core30Signed(delta)}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="num">
                            {unit.changedSlots.length > 0 ? (
                              <span className="gold" title={`換 ${unit.changedSlots.map((s) => `${s}號`).join("、")}`}>
                                <b>{unit.changedSlots.length}</b> 顆
                              </span>
                            ) : (
                              <span className="dim tiny">沿用</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="tiny dim" style={{ lineHeight: 1.6 }}>
                點任一列可開啟該魔靈的新符文配置；已套用到下方 {core30.selectedCount} 個配裝格與 RTA 模擬配裝。
                面板欄位顯示新數值與和目前的差（綠色提升、紅色下降）。速度順序已依目前由快到慢排好，最右欄可看換了幾顆符文。
              </div>
            </>
          )}
        </div>
      </div>
      {/* ── 常用魔靈池 ───────────────────────────── */}
      <div className="card">
        <div className="card-head">
          <div style={{ minWidth: 0 }}>
            <div className="card-title">
              <Timer size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
              RTA Deck · 常用魔靈池
              {activeEntry && <span className="gold"> · {activeEntry.name}</span>}{" "}
              <span className="dim tiny">{deck.pool.length} / {RTA_POOL_MAX}</span>
            </div>

            <div className="rta-deck-switcher row wrap">
              <span className="tiny dim">RTA Deck 清單</span>
              {library.decks.map((entry) => {
                const active = entry.id === activeDeckId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`rta-deck-chip ${active ? "active" : ""}`}
                    onClick={() => switchDeck(entry.id)}
                    title={active ? `目前 Deck：${entry.name}（${entry.deck.pool.length} 隻）` : `切換至 ${entry.name}（${entry.deck.pool.length} 隻）`}
                  >
                    {active && <Check size={10} />}
                    <span className="rta-deck-chip-name">{entry.name}</span>
                    <span className="dim">（{entry.deck.pool.length} 隻）</span>
                  </button>
                );
              })}
              {deckNameEditing ? (
                <>
                  <input
                    autoFocus
                    className="input"
                    style={{ width: 230 }}
                    value={deckNameDraft}
                    maxLength={RTA_DECK_NAME_MAX}
                    placeholder="輸入 Deck 名稱（最多 40 字）"
                    onChange={(e) => setDeckNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      // 中文輸入法組字時的 Enter 是用來選字，不能當成儲存
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitDeckRename();
                      } else if (e.key === "Escape") {
                        cancelDeckRename();
                      }
                    }}
                    title="輸入新的 Deck 名稱，按 Enter 或「儲存名稱」儲存"
                  />
                  <button type="button" className="btn btn-sm btn-primary" onClick={commitDeckRename}>
                    <Check size={12} /> 儲存名稱
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={cancelDeckRename}>
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={startDeckRename}
                  title="替目前的 RTA Deck 改名"
                >
                  <Pencil size={11} /> 改名
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={undo}
                disabled={undoDepth === 0}
                title={
                  undoDepth > 0
                    ? `復原：${lastUndoLabel}（Ctrl+Z；還可復原 ${undoDepth} 步）`
                    : "目前沒有可復原的操作"
                }
              >
                <RotateCcw size={11} /> 復原{undoDepth > 0 ? `（${undoDepth}）` : ""}
              </button>
              <span className="tiny dim">共 {library.decks.length} 個 Deck · 點選 Deck 名稱可切換</span>
            </div>

            <div className="rta-pool-tools row wrap">
              <span className="row tiny" style={{ gap: 5 }}>
                <Crown size={12} className="gold" />
                <span className="dim">速度隊長</span>
                <select
                  className="select"
                  style={{ width: 248 }}
                  value={!deck.leaderOn ? "" : activeLeaderUnitId ?? "__manual"}
                  onChange={(e) => setLeaderUnit(e.target.value)}
                >
                  <option value="">無速度隊長</option>
                  <option value="__manual">手動輸入 %（套用到全部）</option>
                  {leaderOptions.map((option) => {
                    const rtaOk =
                      option.skill.a === "General" ||
                      option.skill.a === "Arena" ||
                      option.skill.a === "Element";
                    const area = SPD_AREA_LABEL[option.skill.a] ?? option.skill.a;
                    const element = option.skill.a === "Element" && option.skill.e ? ` ${option.skill.e}` : "";
                    return (
                      <option key={option.unitId} value={option.unitId} disabled={!rtaOk}>
                        {option.label} · +{option.skill.p}%（{area}{element}）{rtaOk ? "" : "－RTA 不適用"}
                      </option>
                    );
                  })}
                </select>
              </span>

              {deck.leaderOn && !activeLeaderUnitId && (
                <span className="row tiny" style={{ gap: 4 }}>
                  <NumberInput
                    className="input mono"
                    min={0}
                    max={50}
                    step={1}
                    value={deck.leaderPct}
                    onChange={setManualLeaderPct}
                    style={{ width: 70 }}
                    title="手動速度隊長技 %"
                  />
                  <span className="dim">%</span>
                </span>
              )}
              {deck.leaderOn && activeLeaderUnitId && (
                <span className="chip gold" title="隊長技依屬性 / 內容自動套用">
                  {leaderDesc}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: "0 4px", fontSize: 10 }}
                    onClick={() => setLeaderUnit("__manual")}
                  >
                    改手動
                  </button>
                </span>
              )}

              <span className="row tiny" style={{ gap: 4 }}>
                <span className="dim">速度建築</span>
                <NumberInput
                  className="input mono"
                  min={0}
                  max={50}
                  step={1}
                  value={deck.towerSpd}
                  onChange={(v) => update((prev) => ({ ...prev, towerSpd: Math.max(0, Math.min(50, v)) }))}
                  style={{ width: 58 }}
                  title="速度圖騰 / 速度建築 %：會加進「戰鬥速度」（速度隊長另外加）；RTA 預設 0，要模擬 15% 就填 15"
                />
                <span className="dim">%</span>
              </span>

              <span className="row tiny" style={{ gap: 4 }}>
                <span className="dim">速度來源</span>
                <span className="tabs">
                  <button
                    type="button"
                    className={`tab ${speedSource === "current" ? "active" : ""}`}
                    onClick={() => setSpeedSource("current")}
                    title="使用遊戲中目前的 RTA 配裝"
                  >
                    目前配裝
                  </button>
                  <button
                    type="button"
                    className={`tab ${speedSource === "planned" ? "active" : ""}`}
                    onClick={() => setSpeedSource("planned")}
                    title="使用上次一鍵配符的結果（沒有結果的魔靈會沿用目前配裝）"
                  >
                    配符結果
                  </button>
                </span>
              </span>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={applyPoolOrder}
                disabled={poolRows.length === 0}
                title="把常用魔靈池的戰鬥速度順序套用到下方配符用的速度串接"
              >
                <ArrowDown size={11} /> 套用順序
              </button>
              {(manualSpeedCount > 0 || manualPanelCount > 0) && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={resetManualSpeeds}>
                  <RotateCcw size={11} /> 清除手動速度（{manualSpeedCount + manualPanelCount}）
                </button>
              )}
            </div>

            <div className="card-sub">
              最多選 {RTA_POOL_MAX} 隻常用魔靈，依戰鬥速度由快到慢排序（基礎＋符文附加＋速度建築＋速度隊長）。
              下方速度可直接修改；點魔靈面板可調整「面板附加速度」，修改後會立即重算戰鬥速度與排序，
              手動修改後會多顯示反推的對應面板速度。點魔靈圖示可設這隻的「配裝條件」（符文組合、2/4/6 主屬性、副屬性權重 1–3、面板下限），
              儲存後按「計算」一起檢查所有已設定魔靈配不配得出來；也可在下方「速度鏈」啟用戰鬥速度條件（相鄰差距 0–2／1–2、最後一隻速度下限），計算時一起求解。按右上角 ＋ 可加入配裝格。
              「新增 RTA Deck」可一次選最多 {RTA_POOL_MAX} 隻魔靈建立新的常用魔靈池。
              按「複數排除」可以一次點選多隻魔靈，把她們目前裝備的符文一次排除（配符時不會再用）。
              操作錯誤時可按「復原」（Ctrl+Z）回到上一步。
              遊戲中的最愛移除後，可按「一鍵清除」同步移除已不在最愛的魔靈。
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setNewDeckOpen(true)}
              title="建立新的 RTA Deck：一次選擇最多 80 隻魔靈，建立後取代目前常用魔靈池與配裝格"
            >
              <Plus size={12} /> 新增 RTA Deck
            </button>
            <button
              type="button"
              className={`btn btn-sm ${configuredWishCount > 0 ? "btn-primary" : "btn-ghost"}`}
              onClick={runWishPlan}
              disabled={wishRunning}
              title="計算所有已設定配裝條件的魔靈是否配得出來：先逐隻單獨測試，再同時分配不重複的符文"
            >
              <Sparkles size={12} /> {wishRunning ? "計算中…" : `計算（${configuredWishCount} 隻）`}
            </button>
            {favorites.length > 0 && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={addFavoritePool} title="把 RTA 最愛加入常用魔靈池">
                <Swords size={12} /> 加入 RTA 最愛
              </button>
            )}
            {favorites.length > 0 && stalePoolIds.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={clearStalePool}
                title={`一鍵移除 ${stalePoolIds.length} 隻已不在 RTA 最愛的魔靈，並同步清空對應配裝格`}
              >
                <Trash2 size={12} /> 一鍵清除（{stalePoolIds.length}）
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${bulkExclude ? "btn-primary" : "btn-ghost"}`}
              onClick={() => {
                setBulkExclude((v) => !v);
                setBulkPicked(new Set());
              }}
              title="開啟後可一次點選多隻魔靈，再把她們目前 RTA 配裝（沒有 RTA 就用一般配裝）的符文一次排除"
            >
              <Check size={12} /> {bulkExclude ? "結束複數排除" : "複數排除"}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setPoolPicker(true)}>
              <Search size={12} /> 選擇魔靈
            </button>
          </div>
        </div>
        <div className="card-pad">
          {bulkExclude && (
            <div className="rta-bulk-bar">
              <span className="tiny">
                複數排除：已選 <b className="gold">{bulkPicked.size}</b> 隻魔靈
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setBulkPicked(new Set(poolRows.map((r) => r.unit.id)))}
              >
                全選
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={bulkPicked.size === 0}
                onClick={() => setBulkPicked(new Set())}
              >
                清除選取
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={bulkPicked.size === 0}
                onClick={excludePickedRunes}
              >
                <Trash2 size={12} /> 排除所選的符文
              </button>
              <span className="tiny dim">
                點魔靈圖示可多選；排除的是目前 RTA 配裝的符文（沒有 RTA 配裝時用一般配裝），配符時不會再選到。
              </span>
            </div>
          )}
          {poolRows.length === 0 ? (
            <div className="empty" style={{ padding: "22px 16px" }}>
              常用魔靈池是空的。可以按「加入 RTA 最愛」或「選擇魔靈」開始。
            </div>
          ) : (
            <div className="rta-deck-pool">
              {poolRows.map((row, i) => {
                const used = deck.slots.some((s) => s.unitId === row.unit.id);
                const isLeader = activeLeaderUnitId === row.unit.id;
                const noLead = deck.leaderOn && row.leaderPct === 0;
                const picked = bulkPicked.has(row.unit.id);
                const wish = wishes[row.unit.id];
                const wishActive = rtaWishIsActive(wish);
                const wishStatus = rtaWishStatusOf(wishPlan, row.unit.id);
                const wishTitle =
                  wishActive && wish
                    ? `配裝條件：${rtaWishSetSummary(wish)}｜${rtaWishMainSummary(wish)}${wishStatus ? `｜計算結果：${WISH_STATUS_LABEL[wishStatus]}` : "｜尚未計算"}`
                    : "尚未設定配裝條件（點魔靈圖示可設定）";
                return (
                  <div
                    key={row.unit.id}
                    className={`rta-pool-item ${used ? "used" : ""} ${isLeader ? "leader" : ""} ${noLead ? "no-lead" : ""} ${bulkExclude ? "picking" : ""} ${picked ? "picked" : ""}`}
                    style={{ cursor: bulkExclude ? "default" : "pointer" }}
                    onClick={(e) => {
                      if (bulkExclude) return;
                      // 點面板任意空白處都能開明細；按鈕 / 輸入框維持原本行為
                      const target = e.target as HTMLElement;
                      if (target.closest("button, input, select, textarea, a, label")) return;
                      openUnitDetail(row.unit.id);
                    }}
                    title={
                      bulkExclude
                        ? `${unitLabel(row.unit)}：${picked ? "已選取，再點一次取消" : "點擊選取"}`
                        : `${unitLabel(row.unit)} · 戰鬥速度 ${row.finalSpd}（基礎 ${row.baseSpd} + 面板附加 ${row.addSpd} + 建築 ${row.towerPct}% + 隊長 ${row.leaderPct}%）；點擊可設定配裝條件或調整面板附加速度`
                    }
                  >
                    <button
                      type="button"
                      className="rta-pool-open"
                      onClick={() => (bulkExclude ? toggleBulkPick(row.unit.id) : openUnitDetail(row.unit.id))}
                      title={bulkExclude ? "選取 / 取消選取這隻魔靈" : wishTitle}
                    >
                      {bulkExclude && (
                        <span className={`rta-pool-check ${picked ? "on" : ""}`}>
                          {picked ? <Check size={10} /> : null}
                        </span>
                      )}
                      <MonsterIcon id={row.monster.id} size={42} />
                      <span className="rta-pool-name">
                        {isLeader && <Crown size={9} className="gold" style={{ verticalAlign: -1, marginRight: 2 }} />}
                        {unitLabel(row.unit)}
                      </span>
                      {wishActive && (
                        <span className={`rta-pool-wish ${wishStatus ?? "set"}`} title={wishTitle}>
                          {wishStatus === "ok" ? "✓" : wishStatus === "partial" ? "⚠" : wishStatus === "impossible" ? "✕" : "條件"}
                        </span>
                      )}
                    </button>
                    <div className="rta-pool-spd">
                      <span className="rta-pool-rank">{i + 1}</span>
                      <NumberInput
                        className="rta-pool-spd-input mono"
                        min={1}
                        max={9999}
                        step={1}
                        value={row.finalSpd}
                        onChange={(v) => setPoolSpeed(row, v)}
                        onFocus={() => setSpeedEdit({ unitId: row.unit.id, key: row.finalSpd })}
                        onBlur={() => setSpeedEdit(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        title="可直接修改戰鬥速度（手動調整會疊加在計算值上）"
                      />
                      <span className="tiny dim">速</span>
                      {row.adjust !== 0 && (
                        <button
                          type="button"
                          className="rta-pool-spd-reset"
                          title={`手動 ${row.adjust > 0 ? "+" : ""}${row.adjust}；點擊清除`}
                          onClick={() =>
                            update((prev) => {
                              const speedAdjust = { ...prev.speedAdjust };
                              delete speedAdjust[row.unit.id];
                              return { ...prev, speedAdjust };
                            })
                          }
                        >
                          <RotateCcw size={9} />
                        </button>
                      )}
                      {(row.adjust !== 0 || row.panelAdjust !== 0) && (
                        <span
                          className="rta-pool-panel-spd"
                          title={`面板速度 ${row.finalPanelSpd} = 基礎 ${row.baseSpd} + 面板附加 ${row.addSpd}${row.panelAdjust !== 0 ? `（手動 ${row.panelAdjust > 0 ? "+" : ""}${row.panelAdjust}）` : ""}；戰鬥速度 ${row.finalSpd}（建築 ${row.towerPct}% + 隊長 ${row.leaderPct}%）`}
                        >
                          面板 {row.finalPanelSpd}
                          {row.panelAdjust !== 0 && <span className="gold"> · 附加 {row.addSpd}</span>}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="rta-pool-add"
                      title={used ? "已在配裝格" : "加入配裝格"}
                      disabled={used}
                      onClick={() => addSlot(row.unit.id)}
                    >
                      <Plus size={11} />
                    </button>
                    <button type="button" className="rta-pool-del" title="從常用魔靈池移除" onClick={() => removePoolUnit(row.unit.id)}>
                      <X size={10} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* ── 速度鏈條件（戰鬥速度，由快到慢）── */}
          <div className="rta-wish-chain col" style={{ gap: 8 }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div className="card-title" style={{ fontSize: 13 }}>
                  <ListOrdered size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                  速度鏈（戰鬥速度，由快到慢）
                </div>
                <div className="tiny dim" style={{ lineHeight: 1.6 }}>
                  啟用後按「計算」會要求清單中的魔靈照順序排出戰鬥速度：相鄰差距在指定範圍內，最後一隻不低於速度下限。
                  也可以在清單中按「設速限」，替特定幾隻（含中間的魔靈）設定面板速度下限、上限或指定速度。
                  戰鬥速度＝面板速度＋ceil(基礎速度 ×（速度建築%＋速度隊長技%）/ 100)，會計入上方設定的速度建築與隊長技。
                </div>
              </div>
              <label className="row tiny rta-wish-chain-toggle" style={{ gap: 5 }}>
                <input
                  type="checkbox"
                  checked={wishChainCfg.enabled}
                  onChange={(e) =>
                    applySpeedChain(
                      (cfg) => ({ ...cfg, enabled: e.target.checked, order: wishChainOrderIds }),
                      `${e.target.checked ? "啟用" : "停用"}速度鏈條件`,
                    )
                  }
                />
                <span className={wishChainCfg.enabled ? "gold" : "dim"}>啟用速度鏈</span>
              </label>
            </div>
            {wishChainCfg.enabled && (
              <>
                <div className="row wrap" style={{ gap: 10 }}>
                  <span className="row tiny" style={{ gap: 4 }}>
                    <span className="dim">相鄰戰鬥速度差距</span>
                    <select
                      className="select"
                      style={{ width: 160 }}
                      value={`${wishChainCfg.gapMin}-${wishChainCfg.gapMax}`}
                      onChange={(e) => {
                        const [min, max] = e.target.value.split("-").map(Number);
                        applySpeedChain(
                          (cfg) => ({ ...cfg, gapMin: min, gapMax: max }),
                          `設定速度鏈相鄰差距為 ${min}–${max}`,
                        );
                      }}
                      title="由快到慢相鄰兩隻的戰鬥速度差距（前者減後者）必須落在這個範圍"
                    >
                      <option value="0-2">0–2（可同速）</option>
                      <option value="1-2">1–2（不可同速）</option>
                      {!["0-2", "1-2"].includes(`${wishChainCfg.gapMin}-${wishChainCfg.gapMax}`) && (
                        <option value={`${wishChainCfg.gapMin}-${wishChainCfg.gapMax}`}>
                          {wishChainCfg.gapMin}–{wishChainCfg.gapMax}
                        </option>
                      )}
                    </select>
                  </span>
                  <span className="row tiny" style={{ gap: 4 }}>
                    <span className="dim">最後一隻下限</span>
                    <span className="tabs">
                      <button
                        type="button"
                        className={`tab ${wishChainCfg.anchorMode === "panel" ? "active" : ""}`}
                        onClick={() => setWishChainAnchorMode("panel")}
                        title="輸入最後一隻的 RTA 面板總速度（符文＋神器）"
                      >
                        面板速度
                      </button>
                      <button
                        type="button"
                        className={`tab ${wishChainCfg.anchorMode === "bonus" ? "active" : ""}`}
                        onClick={() => setWishChainAnchorMode("bonus")}
                        title="輸入最後一隻的符文附加速度（面板上顯示的 + 數值）"
                      >
                        符文附加 +
                      </button>
                    </span>
                    <NumberInput
                      className="input mono"
                      min={0}
                      max={9999}
                      step={1}
                      value={wishChainCfg.anchorValue}
                      onChange={(v) =>
                        applySpeedChain(
                          (cfg) => ({ ...cfg, anchorValue: Math.max(0, Math.min(9999, Math.round(v))) }),
                          "修改速度鏈最後一隻速度下限",
                        )
                      }
                      style={{ width: 70 }}
                      title={
                        wishChainCfg.anchorMode === "bonus"
                          ? "最後一隻的符文附加速度下限（面板下方的 + 數值）；0 = 不設下限"
                          : "最後一隻的面板總速度下限（不含建築與隊長技）；0 = 不設下限"
                      }
                    />
                  </span>
                </div>
                <div className="tiny rta-wish-chain-hint">
                  {wishChainLastUnit && wishChainLastMonster ? (
                    wishChainCfg.anchorMode === "bonus" ? (
                      <>
                        最後一隻 <b>{unitLabel(wishChainLastUnit)}</b>：符文附加 +{wishChainCfg.anchorValue} → 面板速度{" "}
                        <b className="gold">{wishChainLastBaseSpd + wishChainCfg.anchorValue}</b>（基礎 {wishChainLastBaseSpd}）→
                        戰鬥速度{" "}
                        <b className="gold">{wishChainLastBaseSpd + wishChainCfg.anchorValue + wishChainLastBonus}</b>
                        （速度加成 +{wishChainLastBonus}＝ceil(基礎 {wishChainLastBaseSpd} ×（建築 {Math.max(0, deck.towerSpd)}%＋隊長{" "}
                        {leaderPctFor(wishChainLastMonster)}%）/ 100)）
                      </>
                    ) : (
                      <>
                        最後一隻 <b>{unitLabel(wishChainLastUnit)}</b>：面板速度{" "}
                        <b className="gold">{wishChainCfg.anchorValue}</b> + 速度加成 +{wishChainLastBonus}（ceil(基礎{" "}
                        {wishChainLastBaseSpd} ×（建築 {Math.max(0, deck.towerSpd)}%＋隊長 {leaderPctFor(wishChainLastMonster)}%）/
                        100)）→ 戰鬥速度下限{" "}
                        <b className="gold">
                          {wishChainCfg.anchorValue > 0 ? wishChainCfg.anchorValue + wishChainLastBonus : "未設定"}
                        </b>
                      </>
                    )
                  ) : (
                    <>戰鬥速度＝面板速度＋ceil(基礎速度 ×（速度建築%＋速度隊長技%）/ 100)；目前尚未有可排入速度鏈的魔靈。</>
                  )}
                </div>
                {wishChainOrderIds.length === 0 ? (
                  <div className="tiny dim">
                    {activeWishIds.length > 0
                      ? "已設定的魔靈目前都被移出速度鏈了；可在下方「未列入速度鏈」按一下重新加入，或按「恢復全部」。"
                      : "還沒有任何已設定的魔靈可排入速度鏈：先點魔靈圖示，在「配裝條件」分頁設定並儲存，魔靈就會自動接在速度鏈後面。"}
                  </div>
                ) : (
                  <div className="rta-wish-chain-list">
                    {wishChainOrderIds.map((id, i) => {
                      const unit = unitOf(id);
                      const monster = monsterOfUnit(unit);
                      if (!unit || !monster) return null;
                      const baseSpd = baseStats(monster, unit.stars, unit.level).spd;
                      const bonus = wishBattleBonusOf(unit, monster);
                      const isLast = i === wishChainOrderIds.length - 1;
                      return (
                        <div key={id} className={`rta-wish-chain-row ${isLast ? "last" : ""}`}>
                          <span className="rta-wish-chain-rank">{i + 1}</span>
                          <MonsterIcon id={monster.id} size={22} />
                          <span className="rta-wish-chain-name">
                            {unitLabel(unit)}
                            {isLast && <span className="chip gold rta-wish-chain-last">最後一隻</span>}
                          </span>
                          <span className="tiny dim rta-wish-chain-meta">
                            基礎 {baseSpd} · 加成 +{bonus}
                            {isLast && wishChainLastPanelMin > 0 ? ` · 面板 ≥ ${wishChainLastPanelMin}（戰鬥 ≥ ${wishChainLastBattleMin}）` : ""}
                          </span>
                          {(() => {
                            const lim = wishChainUnitLimits[id];
                            const hasLim = !!lim && (lim.min > 0 || lim.max > 0);
                            const limitLabel = hasLim
                              ? lim.min > 0 && lim.max > 0
                                ? lim.min === lim.max
                                  ? `${lim.min}`
                                  : `${lim.min}–${lim.max}`
                                : lim.min > 0
                                  ? `≥ ${lim.min}`
                                  : `≤ ${lim.max}`
                              : "";
                            return (
                              <button
                                type="button"
                                className={`rta-wish-chain-limit-btn ${hasLim ? "set" : ""} ${wishChainLimitEditId === id ? "active" : ""}`}
                                onClick={() => setWishChainLimitEditId((prev) => (prev === id ? null : id))}
                                title={
                                  hasLim
                                    ? `面板速度限制 ${limitLabel}（點擊修改）`
                                    : "設定這隻的面板速度下限／上限（可指定特定幾隻的速度）"
                                }
                              >
                                {hasLim ? `速限 ${limitLabel}` : "設速限"}
                              </button>
                            );
                          })()}
                          <span className="row rta-wish-chain-moves" style={{ gap: 2 }}>
                            <button
                              type="button"
                              className="rta-wish-chain-move"
                              disabled={i === 0}
                              onClick={() => moveWishChainUnit(i, -1)}
                              title="往前（更快）"
                            >
                              <ArrowUp size={11} />
                            </button>
                            <button
                              type="button"
                              className="rta-wish-chain-move"
                              disabled={isLast}
                              onClick={() => moveWishChainUnit(i, 1)}
                              title="往後（更慢）"
                            >
                              <ArrowDown size={11} />
                            </button>
                            <button
                              type="button"
                              className="rta-wish-chain-move remove"
                              onClick={() => removeWishChainUnit(id)}
                              title="從速度鏈移除（配裝條件與計算仍保留；可按「復原」還原）"
                            >
                              <Trash2 size={10} />
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {wishChainLimitEditId != null && wishChainOrderIds.includes(wishChainLimitEditId) && (() => {
                  const editId = wishChainLimitEditId;
                  const unit = unitOf(editId);
                  const monster = monsterOfUnit(unit);
                  if (!unit || !monster) return null;
                  const lim = wishChainUnitLimits[editId] ?? { min: 0, max: 0 };
                  const baseSpd = baseStats(monster, unit.stars, unit.level).spd;
                  const bonus = wishBattleBonusOf(unit, monster);
                  const pos = wishChainOrderIds.indexOf(editId) + 1;
                  const labelFor = (next: { min: number; max: number }) =>
                    `修改速度鏈第 ${pos} 隻 ${unitLabel(unit)} 的速度限制${next.min > 0 || next.max > 0 ? "" : "（清除）"}`;
                  return (
                    <div className="rta-wish-chain-limit-editor col" style={{ gap: 6 }}>
                      <div className="row between wrap" style={{ gap: 6 }}>
                        <div className="tiny">
                          第 {pos} 隻 <b>{unitLabel(unit)}</b> 的面板速度限制
                          <span className="dim">（RTA 面板：符文＋神器，不含建築與隊長；0 = 不限）</span>
                        </div>
                        <div className="row" style={{ gap: 4 }}>
                          {(lim.min > 0 || lim.max > 0) && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setWishChainUnitLimit(editId, { min: 0, max: 0 }, `清除第 ${pos} 隻 ${unitLabel(unit)} 的速度限制`)}
                            >
                              <RotateCcw size={11} /> 清除這隻速限
                            </button>
                          )}
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setWishChainLimitEditId(null)}>
                            完成
                          </button>
                        </div>
                      </div>
                      <div className="row wrap" style={{ gap: 10, alignItems: "flex-end" }}>
                        <label className="row tiny" style={{ gap: 4 }}>
                          <span className="dim">面板下限</span>
                          <NumberInput
                            className="input mono"
                            min={0}
                            max={9999}
                            step={1}
                            value={lim.min}
                            onChange={(v) => {
                              const min = Math.max(0, Math.min(9999, Math.round(v) || 0));
                              const max = lim.max > 0 && min > lim.max ? min : lim.max;
                              setWishChainUnitLimit(editId, { min, max }, labelFor({ min, max }));
                            }}
                            style={{ width: 72 }}
                            title="這隻的面板速度下限；0 = 不限。設定後相鄰差距仍須符合速度鏈規則。"
                          />
                        </label>
                        <label className="row tiny" style={{ gap: 4 }}>
                          <span className="dim">面板上限</span>
                          <NumberInput
                            className="input mono"
                            min={0}
                            max={9999}
                            step={1}
                            value={lim.max}
                            onChange={(v) => {
                              const max = Math.max(0, Math.min(9999, Math.round(v) || 0));
                              const min = lim.min > 0 && max > 0 && max < lim.min ? max : lim.min;
                              setWishChainUnitLimit(editId, { min, max }, labelFor({ min, max }));
                            }}
                            style={{ width: 72 }}
                            title="這隻的面板速度上限；0 = 不限。設定後相鄰差距仍須符合速度鏈規則。"
                          />
                        </label>
                        <span className="tiny dim" style={{ lineHeight: 1.6 }}>
                          基礎 {baseSpd} · 加成 +{bonus} → 戰鬥速度：下限 {lim.min > 0 ? lim.min + bonus : "不限"}／上限{" "}
                          {lim.max > 0 ? lim.max + bonus : "不限"}
                          {wishChainLastPanelMin > 0 && wishChainOrderIds[wishChainOrderIds.length - 1] === editId
                            ? `（另有最後一隻下限 ${wishChainLastPanelMin}，實際取較高者）`
                            : ""}
                        </span>
                      </div>
                      {lim.min > 0 && lim.max > 0 && lim.min === lim.max && (
                        <div className="tiny dim">下限＝上限：代表這隻指定面板速度 {lim.min}。</div>
                      )}
                    </div>
                  );
                })()}
                {excludedChainActiveIds.length > 0 && (
                  <div className="rta-wish-chain-excluded row wrap" style={{ gap: 5, alignItems: "center" }}>
                    <span className="tiny dim">未列入速度鏈（{excludedChainActiveIds.length}）：</span>
                    {excludedChainActiveIds.map((id) => {
                      const unit = unitOf(id);
                      if (!unit) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          className="rta-wish-chain-excluded-chip"
                          onClick={() => includeWishChainUnit(id)}
                          title="按一下重新加入速度鏈（排在最後面；配裝條件與計算仍保留）"
                        >
                          <Plus size={10} /> {unitLabel(unit)}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={restoreAllWishChainUnits}
                      title="把所有已設定魔靈重新列入速度鏈"
                    >
                      恢復全部
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {(wishError || wishPlan || configuredWishCount > 0 || savedWishPlans.length > 0) && (
            <div className="rta-wish-results col" style={{ gap: 8, marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line-soft)" }}>
              {wishError && (
                <div className="rta-deck-error">
                  {wishError}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setWishError(null)} style={{ marginLeft: 8 }}>
                    關閉
                  </button>
                </div>
              )}
              {wishPlan ? (
                <>
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <div>
                      <div className="card-title" style={{ fontSize: 13 }}>
                        <Sparkles size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                        {viewedSavedWishPlan ? "已儲存的計算結果" : "配裝條件計算結果"}
                      </div>
                      <div className="tiny dim" style={{ lineHeight: 1.6 }}>
                        {viewedSavedWishPlan
                          ? `這是 ${formatSavedPlanTime(viewedSavedWishPlan.savedAt)} 儲存的唯讀快照（含當時的配裝條件、速度鏈與每隻符文）；按上方「計算」可重新計算最新結果，或按「關閉結果」回到目前狀態。`
                          : "先逐隻單獨測試，再同時分配不重複的符文；「部分達成」代表被其他魔靈搶走符文或條件太緊而差一點，做不到代表目前符文池找不到符合的組合（可放寬條件再算一次）。計算完按「儲存結果」可保留這份結果，之後再打開查看。"}
                      </div>
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span className="chip gold">設定 {wishPlan.configuredCount} 隻</span>
                      <span className="chip green">✓ 達成 {wishPlan.okCount}</span>
                      {wishPlan.partialCount > 0 && <span className="chip gold">⚠ 部分 {wishPlan.partialCount}</span>}
                      {wishPlan.impossibleCount > 0 && <span className="chip red">✕ 做不到 {wishPlan.impossibleCount}</span>}
                      <span className="chip muted">符文池 {wishPlan.poolSize} 顆</span>
                      <span className="chip muted">耗時 {wishPlan.elapsedMs} ms</span>
                      {viewedSavedWishPlan ? (
                        <span className="chip gold" title={`儲存時間 ${formatSavedPlanTime(viewedSavedWishPlan.savedAt)}`}>
                          <History size={11} style={{ verticalAlign: -1, marginRight: 3 }} />
                          已儲存 · {formatSavedPlanTime(viewedSavedWishPlan.savedAt)}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={saveWishPlanResult}
                          title={`把這次計算結果存在這個 RTA Deck，之後可打開查看（最多保留 ${RTA_WISH_SAVED_PLANS_MAX} 筆；本機與雲端同步）`}
                        >
                          <Save size={12} /> 儲存結果
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setWishPlan(null);
                          setWishViewedSavedId(null);
                          setWishRuneUnitId(null);
                        }}
                        title={viewedSavedWishPlan ? "關閉顯示的已儲存結果（不會刪除儲存資料）" : "清除這次計算結果（不會刪除配裝條件）"}
                      >
                        {viewedSavedWishPlan ? "關閉結果" : "清除結果"}
                      </button>
                    </div>
                  </div>
                  {wishPlan.warnings.length > 0 && (
                    <div className="tiny gold">
                      {wishPlan.warnings.map((warning, i) => (
                        <div key={i}>⚠ {warning}</div>
                      ))}
                    </div>
                  )}
                  {wishPlan.speedChain && (
                    <div className="rta-wish-chain-result col" style={{ gap: 6 }}>
                      <div className="row between wrap" style={{ gap: 6 }}>
                        <div className="card-title" style={{ fontSize: 12.5 }}>
                          <ListOrdered size={12} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                          速度鏈結果（戰鬥速度由快到慢）
                        </div>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <span className={`chip ${wishPlan.speedChain.ok ? "green" : "gold"}`}>
                            {wishPlan.speedChain.ok ? "✓ 速度鏈符合" : "⚠ 速度鏈未完全符合"}
                          </span>
                          <span className="chip muted">
                            相鄰差距 {wishPlan.speedChain.gapMin}–{wishPlan.speedChain.gapMax}
                          </span>
                          {wishPlan.speedChain.lastPanelMin > 0 && (
                            <span className="chip muted">
                              最後一隻面板 ≥ {wishPlan.speedChain.lastPanelMin}（戰鬥速度 ≥{" "}
                              {wishPlan.speedChain.lastBattleMin}）
                            </span>
                          )}
                        </div>
                      </div>
                      {wishPlan.speedChain.misses.length > 0 && (
                        <div className="tiny gold rta-wish-chain-misses">
                          {wishPlan.speedChain.misses.map((miss, i) => (
                            <div key={i}>⚠ {miss}</div>
                          ))}
                        </div>
                      )}
                      <div className="table-scroll">
                        <table className="table rta-wish-chain-table">
                          <thead>
                            <tr>
                              <th className="num">#</th>
                              <th>魔靈</th>
                              <th className="num">戰鬥速度</th>
                              <th className="num">面板速度</th>
                              <th className="num">加成</th>
                              <th className="num">與下一隻差</th>
                              <th>結果</th>
                            </tr>
                          </thead>
                          <tbody>
                            {wishPlan.speedChain.rows.map((row, i) => {
                              const sc = wishPlan.speedChain!;
                              const isLast = i === sc.rows.length - 1;
                              const panelMin = row.panelMin ?? (isLast && sc.lastPanelMin > 0 ? sc.lastPanelMin : 0);
                              const panelMax = row.panelMax ?? 0;
                              const panelBad =
                                row.panelSpd != null &&
                                (row.speedOk === false ||
                                  (panelMin > 0 && row.panelSpd < panelMin) ||
                                  (panelMax > 0 && row.panelSpd > panelMax));
                              const gapBad = !isLast && (row.gapToNext == null || !row.gapOk);
                              const rowBad = row.battleSpd == null || panelBad || gapBad;
                              let resultText: string;
                              if (row.battleSpd == null) {
                                resultText = "沒有可用配法";
                              } else {
                                const parts: string[] = [];
                                if (row.panelSpd != null && (panelMin > 0 || panelMax > 0)) {
                                  if (panelMin > 0 && row.panelSpd < panelMin) {
                                    parts.push(`✕ 面板 ${row.panelSpd} 低於下限 ${panelMin}`);
                                  } else if (panelMax > 0 && row.panelSpd > panelMax) {
                                    parts.push(`✕ 面板 ${row.panelSpd} 高於上限 ${panelMax}`);
                                  } else if (panelBad) {
                                    parts.push(`✕ 面板 ${row.panelSpd} 不符限制`);
                                  } else {
                                    parts.push(
                                      panelMin > 0 && panelMax > 0
                                        ? "✓ 面板在範圍內"
                                        : panelMin > 0
                                          ? "✓ 不低於下限"
                                          : "✓ 不高於上限",
                                    );
                                  }
                                }
                                if (!isLast) {
                                  parts.push(
                                    row.gapToNext == null
                                      ? gapBad
                                        ? "✕ 無法比較差距"
                                        : "—"
                                      : row.gapOk
                                        ? "✓ 差距合格"
                                        : `✕ 差距 ${row.gapToNext}（要求 ${sc.gapMin}–${sc.gapMax}）`,
                                  );
                                }
                                resultText = parts.join(" · ") || "—";
                              }
                              return (
                                <tr key={row.unitId} className={rowBad ? "rta-wish-chain-bad" : ""}>
                                  <td className="num mono">{i + 1}</td>
                                  <td>
                                    <span className="rta-wish-chain-result-name">{row.name}</span>
                                    {panelMin > 0 && (
                                      <span className="rta-wish-chain-boundtag">下限 {panelMin}</span>
                                    )}
                                    {panelMax > 0 && (
                                      <span className="rta-wish-chain-boundtag">上限 {panelMax}</span>
                                    )}
                                  </td>
                                  <td className="num mono">
                                    <b>{row.battleSpd == null ? "—" : row.battleSpd}</b>
                                  </td>
                                  <td className="num mono">{row.panelSpd == null ? "—" : row.panelSpd}</td>
                                  <td className="num mono dim">+{row.bonus}</td>
                                  <td className="num mono">{row.gapToNext == null ? "—" : row.gapToNext}</td>
                                  <td className="tiny" style={{ color: rowBad ? "var(--red)" : "var(--green)" }}>
                                    {resultText}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  <div className="rta-wish-sort row wrap" style={{ gap: 6, alignItems: "center" }}>
                    <span className="tiny dim">排序</span>
                    <select
                      className="select"
                      style={{ width: 150 }}
                      value={wishSortKey}
                      onChange={(e) => {
                        setWishSortKey(e.target.value as WishSortKey);
                        setWishSortDir("desc");
                      }}
                      title="把計算結果的魔靈依指定欄位排序"
                    >
                      {WISH_SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {wishSortKey !== "default" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setWishSortDir((d) => (d === "desc" ? "asc" : "desc"))}
                        title="切換排序方向"
                      >
                        {wishSortDir === "desc" ? "由高到低 ↓" : "由低到高 ↑"}
                      </button>
                    )}
                    {wishSortKey === "spd" && (
                      <>
                        <span className="tabs">
                          <button
                            type="button"
                            className={`tab ${wishSpeedSortMode === "panel" ? "active" : ""}`}
                            onClick={() => setWishSpeedSortMode("panel")}
                            title="依 RTA 面板速度排序（符文＋神器，不含建築與隊長）"
                          >
                            面板速度
                          </button>
                          <button
                            type="button"
                            className={`tab ${wishSpeedSortMode === "battle" ? "active" : ""}`}
                            onClick={() => setWishSpeedSortMode("battle")}
                            title={`依戰鬥速度排序（面板速度＋ceil(基礎速度 ×（速度建築 ${WISH_SORT_TOWER_SPD}%＋隊長技%）/ 100)）`}
                          >
                            戰鬥速度
                          </button>
                        </span>
                        {wishSpeedSortMode === "battle" && (
                          <>
                            <span className="tiny dim">速度隊長</span>
                            <select
                              className="select"
                              style={{ width: 210 }}
                              value={wishSortLeaderId ?? 0}
                              onChange={(e) => setWishSortLeaderId(Number(e.target.value) || null)}
                              title="戰鬥速度排序時套用的速度隊長技（只對符合範圍的魔靈生效）"
                            >
                              <option value={0}>無速度隊長</option>
                              {wishSortLeaderOptions.map((opt) => (
                                <option key={opt.unitId} value={opt.unitId}>
                                  {opt.label} · +{opt.skill.p}%（{SPD_AREA_LABEL[opt.skill.a]}
                                  {opt.skill.e ? ` ${opt.skill.e}` : ""}）
                                </option>
                              ))}
                            </select>
                            <span
                              className="chip muted"
                              title={`排序用戰鬥速度 = 面板速度 + ceil(基礎速度 ×（速度建築 ${WISH_SORT_TOWER_SPD}% + 隊長技%）/ 100)`}
                            >
                              速度建築固定 +{WISH_SORT_TOWER_SPD}%
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  <div className="table-scroll">
                    <table className="table rta-wish-table">
                      <thead>
                        <tr>
                          <th>狀態</th>
                          <th>魔靈</th>
                          <th>條件（套裝／主屬性）</th>
                          {RTA_WISH_STAT_KEYS.map((key) => (
                            <th key={key} className="num">{RTA_WISH_STAT_LABEL[key]}</th>
                          ))}
                          <th>未達成／缺少</th>
                          <th className="num">符文</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedWishUnits.map((unit) => {
                          const wish = viewedWishes[unit.unitId];
                          const chipClass = unit.status === "ok" ? "green" : unit.status === "partial" ? "gold" : "red";
                          const missText = unit.misses.map(wishMissText).join("；");
                          return (
                            <tr key={unit.unitId}>
                              <td>
                                <span className={`chip ${chipClass}`} title={unit.standaloneOk ? undefined : "單獨測試（不看其他魔靈）就已經做不到"}>
                                  {WISH_STATUS_LABEL[unit.status]}
                                </span>
                                {!unit.standaloneOk && unit.status === "impossible" && (
                                  <div className="tiny dim" style={{ marginTop: 2 }}>單獨也不行</div>
                                )}
                              </td>
                              <td>
                                <span className="row" style={{ gap: 5 }}>
                                  <MonsterIcon id={unit.master} size={22} />
                                  <b>{unit.name}</b>
                                </span>
                              </td>
                              <td className="tiny" title={wish ? wishConditionTitle(wish) : undefined}>
                                <div>{wish ? rtaWishSetSummary(wish) : "—"}</div>
                                <div className="dim">{wish ? rtaWishMainSummary(wish) : ""}</div>
                              </td>
                              {RTA_WISH_STAT_KEYS.map((key) => {
                                const value = unit.stats ? unit.stats[key] : null;
                                const short = unit.misses.find((m): m is Extract<RtaWishMiss, { type: "min" }> => m.type === "min" && m.key === key);
                                const battleSort =
                                  key === "spd" && wishSortKey === "spd" && wishSpeedSortMode === "battle"
                                    ? wishBattleSpeedForSort(unit)
                                    : null;
                                return (
                                  <td
                                    key={key}
                                    className="num mono"
                                    style={short ? { color: "var(--red)" } : undefined}
                                    title={short ? `需要 ${fmt(short.required)}，實際 ${fmt(short.actual)}` : undefined}
                                  >
                                    {value == null ? "—" : fmt(value)}
                                    {battleSort != null && (
                                      <div
                                        className="tiny gold mono"
                                        style={{ lineHeight: 1.35 }}
                                        title={`戰鬥速度 ${fmt(battleSort)}（面板 ${fmt(value ?? 0)}；速度建築固定 +${WISH_SORT_TOWER_SPD}%${wishSortLeaderSkill ? `、所選速度隊長技 +${wishSortLeaderSkill.p}%（符合範圍才套用）` : "、無速度隊長"}）`}
                                      >
                                        戰鬥 {fmt(battleSort)}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="tiny" style={{ whiteSpace: "normal", minWidth: 150, color: unit.misses.length > 0 ? "var(--gold)" : "var(--muted-2)" }}>
                                {missText || (unit.status === "ok" ? "全部達成" : "—")}
                              </td>
                              <td className="num">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  disabled={unit.runeIds.length !== 6}
                                  onClick={() => setWishRuneUnitId(unit.unitId)}
                                  title={unit.standaloneOk ? "查看這隻配到的 6 顆符文" : "單獨測試的最佳努力配法（不列入聯合分配）"}
                                >
                                  {unit.standaloneOk ? "看符文" : "參考符文"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="tiny dim" style={{ lineHeight: 1.6 }}>
                    「單獨也不行」的魔靈只會顯示自己單獨測試時最接近條件的配法（參考用），不會佔用其他魔靈的符文；
                    其餘魔靈已同時分配且符文不重複。按「看符文」可看每顆符文的配置與分數。
                  </div>
                </>
              ) : (
                !wishError &&
                configuredWishCount > 0 && (
                  <div className="tiny dim">
                    已設定 <b className="gold">{configuredWishCount}</b> 隻魔靈的配裝條件；按上方「計算」就會檢查全部條件是否配得出來。
                  </div>
                )
              )}
              {savedWishPlans.length > 0 && (
                <div className="rta-wish-saved col" style={{ gap: 6 }}>
                  <div className="row between wrap" style={{ gap: 6 }}>
                    <div className="card-title" style={{ fontSize: 12.5 }}>
                      <History size={12} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                      已儲存的結果（{savedWishPlans.length}）
                    </div>
                    <span className="tiny dim">
                      存在這個 RTA Deck 的本機與雲端備份，之後重新整理或換裝置同步後仍可按「查看」打開；最多保留 {RTA_WISH_SAVED_PLANS_MAX} 筆。
                    </span>
                  </div>
                  <div className="rta-wish-saved-list">
                    {savedWishPlans.map((saved) => {
                      const r = saved.result;
                      const viewing = viewedSavedWishPlan?.id === saved.id && wishPlan != null;
                      return (
                        <div key={saved.id} className={`rta-wish-saved-item ${viewing ? "viewing" : ""}`}>
                          <div className="row wrap" style={{ gap: 5, flex: "1 1 auto", minWidth: 0 }}>
                            <span className="mono rta-wish-saved-time">{formatSavedPlanTime(saved.savedAt)}</span>
                            <span className="chip muted">設定 {r.configuredCount} 隻</span>
                            <span className="chip green">✓ 達成 {r.okCount}</span>
                            {r.partialCount > 0 && <span className="chip gold">⚠ 部分 {r.partialCount}</span>}
                            {r.impossibleCount > 0 && <span className="chip red">✕ 做不到 {r.impossibleCount}</span>}
                            {r.speedChain && (
                              <span className={`chip ${r.speedChain.ok ? "green" : "gold"}`}>
                                {r.speedChain.ok ? "速度鏈 ✓" : "速度鏈 ⚠"}
                              </span>
                            )}
                          </div>
                          <div className="row" style={{ gap: 4, flex: "none" }}>
                            <button
                              type="button"
                              className={`btn btn-sm ${viewing ? "btn-ghost" : "btn-primary"}`}
                              disabled={viewing}
                              onClick={() => viewSavedWishPlan(saved)}
                              title={viewing ? "目前正在查看這筆結果" : "打開這筆已儲存的結果（唯讀快照，不會改動目前條件）"}
                            >
                              <Eye size={11} /> {viewing ? "查看中" : "查看"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => deleteSavedWishPlan(saved.id)}
                              title="刪除這筆已儲存的結果（可按「復原」還原）"
                            >
                              <Trash2 size={11} /> 刪除
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── 配符與速度順序 ───────────────────────── */}
      <div className="card">
        <div className="card-head">
          <div>
            <div className="card-title">RTA Deck · 配裝與速度順序</div>
            <div className="card-sub">
              最多 {RTA_SLOTS_MAX} 隻。速度順序與數值下限是「限制條件」，預設在符合條件下把符文評分（水準）最大化。
              每隻可在「設定」裡加焦點屬性（含優先次序）與配符優先次序；一鍵配符會同時產生多組「符文不重複」的組合。
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <select
              className="select"
              style={{ width: 150 }}
              value={deck.objective}
              onChange={(e) => update((prev) => ({ ...prev, objective: e.target.value as RtaDeckObjective }))}
              title={RTA_DECK_OBJECTIVES.find((o) => o.value === deck.objective)?.hint}
            >
              {RTA_DECK_OBJECTIVES.map((o) => (
                <option key={o.value} value={o.value}>
                  目標：{o.label}
                </option>
              ))}
            </select>
            <select className="select" style={{ width: 130 }} value={budgetKey} onChange={(e) => setBudgetKey(e.target.value as BudgetKey)}>
              {(Object.keys(BUDGETS) as BudgetKey[]).map((k) => (
                <option key={k} value={k}>
                  預算：{BUDGETS[k].label}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 118 }}
              value={planCount}
              onChange={(e) => setPlanCount(Number(e.target.value))}
              title="一次產生幾組組合（表格每頁 20 組）"
            >
              {COMBO_PLAN_COUNTS.map((n) => (
                <option key={n} value={n}>組合：{n} 組</option>
              ))}
            </select>
            <button type="button" className="btn btn-sm btn-primary" onClick={runPlan} disabled={running || readyMembers.length === 0}>
              <Wand2 size={13} /> {running ? "配符中…" : `一鍵配 ${readyMembers.length} 隻`}
            </button>
            {running && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={cancelPlan}>
                停止
              </button>
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => addSlot(null)} disabled={deck.slots.length >= RTA_SLOTS_MAX}>
              <Plus size={12} /> 新增格子
            </button>
          </div>
        </div>

        <div className="card-pad col" style={{ gap: 10, borderBottom: "1px solid var(--line-soft)" }}>
          <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
            <span className="chip muted">
              <Crown size={11} /> {deck.leaderOn ? leaderDesc : "未計速度隊長"}
            </span>
            <span className="tiny dim">速度隊長與建築在「常用魔靈池」設定</span>
            <div className="tabs">
              <button
                type="button"
                className={`tab ${deck.gapMode === "at-least" ? "active" : ""}`}
                onClick={() => update((prev) => ({ ...prev, gapMode: "at-least" }))}
                title="後面的角色至少要比前一隻慢指定的速度"
              >
                至少差 N 速
              </button>
              <button
                type="button"
                className={`tab ${deck.gapMode === "exact" ? "active" : ""}`}
                onClick={() => update((prev) => ({ ...prev, gapMode: "exact" }))}
                title="後面的角色要剛好比前一隻慢指定的速度"
              >
                剛好差 N 速
              </button>
            </div>
            <span className="dim tiny" style={{ marginLeft: "auto" }}>
              已設定 {readyMembers.length} / {RTA_SLOTS_MAX} 格
            </span>
          </div>

          {running && (
            <div className="rta-deck-progress">
              <div className="row between tiny" style={{ marginBottom: 4 }}>
                <span>{progress ? `正在配：${progress.label}（${progress.index + 1} / ${progress.total}）` : "準備中…"}</span>
                <span>{progress ? Math.round(((progress.index + 1) / Math.max(1, progress.total)) * 100) : 0}%</span>
              </div>
              <div className="rta-deck-bar">
                <span style={{ width: `${progress ? Math.round(((progress.index + 1) / Math.max(1, progress.total)) * 100) : 0}%` }} />
              </div>
            </div>
          )}
          {error && (
            <div className="rta-deck-error">
              {error}
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setError(null)} style={{ marginLeft: 8 }}>
                關閉
              </button>
            </div>
          )}

          {/* 整體水準：30 隻平均 */}
          {doneRows.length > 0 && (
            <div className="rta-deck-stats">
              <div className="rta-deck-stat">
                <span className="tiny dim">已配好</span>
                <b>{doneRows.length} 隻</b>
              </div>
              <div className="rta-deck-stat">
                <span className="tiny dim">平均水準（效率）</span>
                <b className="gold">{Math.round(avgEff * 10) / 10}%</b>
              </div>
              <div className="rta-deck-stat">
                <span className="tiny dim">平均面板評分</span>
                <b>{Math.round(avgScore * 10) / 10}</b>
              </div>
              <div className="rta-deck-stat">
                <span className="tiny dim">平均速度</span>
                <b>{Math.round(avgSpd * 10) / 10}</b>
              </div>
              <div className="rta-deck-stat">
                <span className="tiny dim">使用符文</span>
                <b>{usedRunes} 顆</b>
              </div>
              {gapIssues.length > 0 && (
                <div className="rta-deck-stat">
                  <span className="tiny dim">速度差符合</span>
                  <b style={{ color: gapIssues.every((g) => g.ok) ? "var(--green)" : "var(--red)" }}>
                    {gapIssues.filter((g) => g.ok).length} / {gapIssues.length}
                  </b>
                </div>
              )}
              {bestRow && (
                <div className="rta-deck-stat">
                  <span className="tiny dim">最高 / 最低</span>
                  <b className="tiny">
                    {labelOf(bestRow.unit)} {Math.round(bestRow.result.eff * 10) / 10}%
                    {worstRow && ` · ${labelOf(worstRow.unit)} ${Math.round(worstRow.result.eff * 10) / 10}%`}
                  </b>
                </div>
              )}
            </div>
          )}

          {/* 配符組合表格：每一列 = 一組同時配好的組合 */}
          <div className="card-pad" style={{ borderTop: "1px solid var(--line-soft)" }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <div>
                <div className="card-title" style={{ fontSize: 13 }}>
                  <ListOrdered size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                  配符組合表格
                  <span className="dim tiny" style={{ fontWeight: 400 }}>
                    {" "}· {comboRowsShown.length} 組
                  </span>
                </div>
                <div className="tiny dim">
                  每一列是一組「{comboSlots.length} 隻同時配好」的組合：符文不重複，並套用速度順序與速度差。
                  焦點優先次序前面的魔靈會先拿走最符合焦點的符文；點一列可看符文配置。
                </div>
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="tiny dim">組合數</span>
                <select
                  className="select"
                  style={{ width: 110 }}
                  value={planCount}
                  onChange={(e) => setPlanCount(Number(e.target.value))}
                  title="一次產生幾組組合；數量越多，運算時間越長"
                >
                  {COMBO_PLAN_COUNTS.map((n) => (
                    <option key={n} value={n}>{n} 組</option>
                  ))}
                </select>
                <span className="tiny dim">排序：點欄位標題 ▲▼</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setComboSort({ key: "score", dir: "desc" });
                    setComboPage(0);
                  }}
                  title="回到組合分數（高到低）"
                >
                  <RotateCcw size={11} /> 重設排序
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={orderByCurrentSpeed}
                  disabled={comboSlots.length === 0}
                  title="依目前／配符後速度由快到慢重排速度順序"
                >
                  <RefreshCw size={11} /> 依速度重排
                </button>
              </div>
            </div>

            {comboRowsShown.length === 0 ? (
              <div className="empty tiny" style={{ padding: "18px 0" }}>
                {comboSlots.length === 0
                  ? "還沒有加入配裝格的魔靈。"
                  : "還沒有一鍵配符結果。按上方「一鍵配 N 隻」就會列出所有組合；結果會存在這個瀏覽器，重新整理或開新分頁也能看到上次的組合。"}
              </div>
            ) : (
              <>
                <div className="row between wrap" style={{ gap: 8, marginTop: 8 }}>
                  <span className="tiny dim">
                    目前套用第 <b className="gold">{activeComboShown > 0 ? activeComboShown : comboIndex + 1}</b> 組
                    {" · "}每頁 {COMBO_PAGE_SIZE} 組
                    {" · "}共使用 {activeComboIds.size} 顆符文
                    {combos.length < comboRowsShown.length && `（顯示 ${comboRowsShown.length}）`}
                  </span>
                  <div className="row" style={{ gap: 5 }}>
                    <button
                      type="button"
                      className="chip muted"
                      style={{ cursor: "pointer" }}
                      disabled={comboPageSafe <= 0}
                      onClick={() => setComboPage((p) => Math.max(0, p - 1))}
                      title="上一頁"
                    >
                      ‹
                    </button>
                    <span className="tiny dim">第 {comboPageSafe + 1} / {comboPageCount} 頁</span>
                    <button
                      type="button"
                      className="chip muted"
                      style={{ cursor: "pointer" }}
                      disabled={comboPageSafe >= comboPageCount - 1}
                      onClick={() => setComboPage((p) => Math.min(comboPageCount - 1, p + 1))}
                      title="下一頁"
                    >
                      ›
                    </button>
                  </div>
                </div>

                <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                  <span className="tiny dim">對照</span>
                  {comboSlots.map((slot, i) => {
                    const unit = unitOf(slot.unitId);
                    const monster = monsterOfUnit(unit);
                    return (
                      <span key={slot.id} className="chip muted" title="表格中這個區塊的數值屬於這隻魔靈">
                        <MonsterIcon id={monster?.id ?? 0} size={14} />
                        {i + 1}. {labelOf(unit)}
                        {slot.priority > 0 && <span className="gold tiny">優先 {slot.priority}</span>}
                      </span>
                    );
                  })}
                </div>

                <div className="table-scroll" style={{ marginTop: 6 }}>
                  <table className="table rta-combo-table" style={{ minWidth: 150 + comboSlots.length * 560 }}>
                    <thead>
                      <tr>
                        <th rowSpan={2} style={{ width: 44 }}>#</th>
                        <th
                          rowSpan={2}
                          className="num rta-combo-sortable"
                          style={{ width: 78 }}
                          onClick={() => toggleComboSort("score")}
                          title="點擊依組合分數排序（再點切換高低）"
                        >
                          分數{comboSortMark("score")}
                        </th>
                        {comboSlots.map((slot, i) => {
                          const unit = unitOf(slot.unitId);
                          const monster = monsterOfUnit(unit);
                          return (
                            <th key={slot.id} colSpan={COMBO_MEMBER_COLUMNS.length} className="rta-combo-group">
                              <span className="row" style={{ gap: 4, justifyContent: "center" }}>
                                <MonsterIcon id={monster?.id ?? 0} size={16} />
                                {i + 1}. {labelOf(unit)}
                                <span className="tiny dim">{TEAM_ROLE_LABELS[slot.role]}</span>
                              </span>
                            </th>
                          );
                        })}
                        <th rowSpan={2} style={{ width: 64 }}>速度差</th>
                      </tr>
                      <tr>
                        {comboSlots.flatMap((slot) =>
                          COMBO_MEMBER_COLUMNS.map((col) => {
                            const key: ComboSortKey = `slot:${slot.id}:${col.key}`;
                            return (
                              <th
                                key={`${slot.id}:${col.key}`}
                                className="num rta-combo-sub rta-combo-sortable"
                                onClick={() => toggleComboSort(key)}
                                title={`點擊依「${col.label}」排序（再點切換高低）`}
                              >
                                {col.label}{comboSortMark(key)}
                              </th>
                            );
                          }),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {comboPageRows.map(({ plan, cells }, rowIdx) => {
                        const selected = activeCombo?.index === plan.index;
                        return (
                          <tr
                            key={plan.index}
                            className={selected ? "is-active" : undefined}
                            style={{ cursor: "pointer" }}
                            onClick={() => setComboDetailId(plan.index)}
                            title="點擊查看這組的符文配置"
                          >
                            <td className="num">
                              <b>{comboPageStart + rowIdx + 1}</b>
                              {selected && <span className="tiny gold"> ●</span>}
                            </td>
                            <td className="num mono">{plan.score || "—"}</td>
                            {cells.flatMap((cell) => {
                              const m = cell.member;
                              if (!m) {
                                return COMBO_MEMBER_COLUMNS.map((col) => (
                                  <td key={`${cell.slot.id}:${col.key}`} className="num dim">—</td>
                                ));
                              }
                              const panel = m.stats.panelSpd ?? m.stats.spd;
                              const baseSpd =
                                cell.unit && cell.monster
                                  ? baseStats(cell.monster, cell.unit.stars, cell.unit.level).spd
                                  : 0;
                              return COMBO_MEMBER_COLUMNS.map((col) => {
                                const key = `${cell.slot.id}:${col.key}`;
                                switch (col.key) {
                                  case "panelSpd":
                                    return (
                                      <td
                                        key={key}
                                        className="num mono"
                                        title={`面板速度 ${Math.round(panel)} = 基礎 ${baseSpd} + 符文 / 套裝 ${Math.round(panel) - baseSpd}`}
                                      >
                                        {Math.round(panel)}
                                      </td>
                                    );
                                  case "spd":
                                    return (
                                      <td key={key} className="num mono">
                                        <b className="gold">{Math.round(m.stats.spd)}</b>
                                      </td>
                                    );
                                  case "hp":
                                    return <td key={key} className="num mono">{fmt(m.stats.hp)}</td>;
                                  case "atk":
                                    return <td key={key} className="num mono">{fmt(m.stats.atk)}</td>;
                                  case "def":
                                    return <td key={key} className="num mono">{fmt(m.stats.def)}</td>;
                                  case "cr":
                                    return <td key={key} className="num mono">{Math.round(m.stats.cr)}%</td>;
                                  case "cd":
                                    return <td key={key} className="num mono">{Math.round(m.stats.cd)}%</td>;
                                  case "acc":
                                    return <td key={key} className="num mono">{Math.round(m.stats.acc)}%</td>;
                                  case "res":
                                    return <td key={key} className="num mono">{Math.round(m.stats.res)}%</td>;
                                  default:
                                    return (
                                      <td key={key} className="num mono">{Math.round(m.eff * 10) / 10}%</td>
                                    );
                                }
                              });
                            })}
                            <td className="tiny">
                              {plan.gaps.length === 0 ? (
                                <span className="dim">—</span>
                              ) : plan.gapsOk ? (
                                <span style={{ color: "var(--green)" }}>
                                  ✓ {plan.gaps.map((g) => g.actual).join("/")}
                                </span>
                              ) : (
                                <span style={{ color: "var(--gold)" }} title={plan.notes.join(" ")}>
                                  ⚠ {plan.gaps.map((g) => g.actual).join("/")}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="tiny dim" style={{ marginTop: 5 }}>
                  「面板速度」= 基礎速度 + 符文／套裝附加速度；「戰鬥速度」= 面板速度 + 速度建築 %（上方設定）+ 速度隊長技。
                  數值下限以面板數值計算（速度下限 = 面板速度），速度順序與速度差則用戰鬥速度。
                  點表格列會彈出符文配置，確認後再按「套用這組」才會套用到下方配裝格（只影響本頁模擬，不會改寫遊戲存檔）。
                  點欄位標題可依該數值排序，再點一次切換高→低／低→高；速度差欄位顯示每隻與前一隻的實際速度差。
                </div>
              </>
            )}
          </div>

          {/* 速度順序 */}
          <div className="rta-speed-box">
            <div className="row between wrap" style={{ gap: 8 }}>
              <div className="card-title" style={{ fontSize: 13 }}>
                <Timer size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                速度順序（A 比 B 快、B 比 C 快）
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className="btn btn-sm btn-ghost" onClick={orderByCurrentSpeed} title="依目前配裝 / 基礎速度由快到慢排序">
                  <RefreshCw size={11} /> 依目前速度排序
                </button>
                <span className="tiny dim">第一隻不受速度差限制；可用 ↑↓ 調整。</span>
              </div>
            </div>
            {speedChain.length === 0 ? (
              <div className="tiny dim" style={{ padding: "10px 0" }}>
                還沒有設定速度順序。把配裝格的「參與速度順序」打開，就會列在這裡。
              </div>
            ) : (
              <div className="rta-speed-list">
                {speedChain.map((slot, i) => {
                  const unit = unitOf(slot.unitId);
                  const info = rtaSpeedOf(slot);
                  const issue = gapIssues.find((x) => x.slotId === slot.id);
                  const prev = i > 0 ? rtaSpeedOf(speedChain[i - 1]) : null;
                  const actual = prev && info ? prev.battleSpd - info.battleSpd : null;
                  return (
                    <div key={slot.id} className={`rta-speed-row ${issue && !issue.ok ? "bad" : ""}`}>
                      <span className="rta-speed-pos">{i + 1}</span>
                      <GripVertical size={12} className="dim" />
                      <MonsterIcon id={monsterOfUnit(unit)?.id ?? 0} size={24} />
                      <span className="rta-speed-name">{labelOf(unit)}</span>
                      <span className="tiny dim">
                        {info ? `${info.battleSpd} 戰鬥速` : "—"}
                        {info?.source === "none" && <span className="dim">（無符文）</span>}
                      </span>
                      {i > 0 ? (
                        <label className="row tiny" style={{ gap: 4 }}>
                          與前一隻差
                          <NumberInput
                            className="input mono"
                            min={0}
                            max={999}
                            step={1}
                            value={slot.gap}
                            onChange={(v) => updateSlot(slot.id, { gap: v })}
                            style={{ width: 58, padding: "3px 6px", fontSize: 11 }}
                          />
                          速
                        </label>
                      ) : (
                        <span className="tiny dim">基準（最快）</span>
                      )}
                      {actual != null && (
                        <span className={`chip ${issue?.ok ? "green" : "red"}`} title="實際速度差">
                          實際 {actual} 速
                        </span>
                      )}
                      <span className="row" style={{ gap: 2, marginLeft: "auto" }}>
                        <button type="button" className="order-step" onClick={() => moveInOrder(slot.id, -1)} disabled={i === 0} title="往前">
                          <ArrowUp size={11} />
                        </button>
                        <button type="button" className="order-step" onClick={() => moveInOrder(slot.id, 1)} disabled={i === speedChain.length - 1} title="往後">
                          <ArrowDown size={11} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ padding: "0 5px", fontSize: 10 }}
                          onClick={() => updateSlot(slot.id, { inOrder: false })}
                          title="不列入速度順序"
                        >
                          移除
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {deck.slots.some((s) => s.unitId != null && !s.inOrder) && (
              <div className="row wrap tiny dim" style={{ gap: 6, marginTop: 6 }}>
                未列入速度順序：
                {deck.slots
                  .filter((s) => s.unitId != null && !s.inOrder)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="chip muted"
                      style={{ cursor: "pointer" }}
                      onClick={() => updateSlot(s.id, { inOrder: true })}
                      title="加入速度順序"
                    >
                      {labelOf(unitOf(s.unitId))} ＋
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* 30 個配裝格 */}
        <div className="card-pad col" style={{ gap: 8 }}>
          {deck.slots.length === 0 ? (
            <div className="empty" style={{ padding: "30px 16px" }}>
              還沒有配裝格。從上面的常用魔靈池按 ＋，或按「新增格子」開始設定。
            </div>
          ) : (
            deck.slots.map((slot, index) => {
              const unit = unitOf(slot.unitId);
              const monster = monsterOfUnit(unit);
              const result = deck.results[slot.id];
              const slotSpeed = rtaSpeedOf(slot);
              const open = openSlots.has(slot.id);
              const sets = result ? setsOf(result.runeIds.map((id) => runeMap.get(id)).filter((r): r is Rune => !!r)) : {};
              return (
                <div key={slot.id} className={`rta-deck-slot ${open ? "open" : ""}`}>
                  <div className="rta-deck-slot-head">
                    <span className="build-rank">{index + 1}</span>
                    <button type="button" className="rta-deck-unit" onClick={() => setPickerSlotId(slot.id)}>
                      {monster ? <MonsterIcon id={monster.id} size={34} /> : <span className="rta-deck-empty-icon"><Plus size={14} /></span>}
                      <span className="col" style={{ gap: 0, minWidth: 0 }}>
                        <b style={{ fontSize: 12.5 }}>{labelOf(unit)}</b>
                        <span className="tiny dim">
                          {unit && monster
                            ? `${ELEMENTS[monster.el as 1]?.name ?? ""} · ${unit.stars}★ Lv.${unit.level} · 基礎 ${monster.spd} 速`
                            : "點擊選擇魔靈"}
                        </span>
                      </span>
                    </button>

                    <span className="rta-deck-summary tiny dim">
                      {slot.set4 > 0
                        ? `${setLabel(slot.set4)} 4 + ${setLabel(slot.set2)} 2`
                        : [slot.set2, slot.set2b, slot.set2c].filter((s) => s > 0).map(setLabel).join(" + ") || "未指定套裝"}
                      {" · "}
                      主屬 {[2, 4, 6].map((n) => (deckSlotMains(slot)[n]?.map((v) => RTA_MAIN_OPTIONS[n as 2 | 4 | 6].find((o) => o.v === v)?.label ?? "?").join(" / ") ?? "不限")).join(" · ")}
                      {Object.keys(slot.min).length > 0 && ` · 下限 ${Object.entries(slot.min).map(([k, v]) => `${MIN_LABEL[k as StatKey]} ${v}`).join("、")}`}
                      {slot.focus.length > 0 && ` · 焦點 ${slot.focus.map((f) => MIN_LABEL[f.key]).join("/")}`}
                      {slot.priority > 0 && ` · 優先 ${slot.priority}`}
                    </span>

                    <span
                      className="rta-deck-speed"
                      title={
                        slotSpeed
                          ? `戰鬥速度 ${slotSpeed.battleSpd}（面板速度 ${slotSpeed.finalPanelSpd} + 建築 ${slotSpeed.towerPct}% + 隊長 ${slotSpeed.leaderPct}%）`
                          : undefined
                      }
                    >
                      {slotSpeed ? (
                        <>
                          <b className="mono gold">{slotSpeed.battleSpd}</b>
                          <span className="tiny dim">戰鬥速</span>
                          <TickBadge spd={slotSpeed.battleSpd} rta />
                          <span className="tiny dim">
                            {result
                              ? `效率 ${Math.round(result.eff * 10) / 10}% · ${OBJECTIVE_LABEL[result.objective] ?? result.objective}`
                              : "目前 RTA 配裝"}
                          </span>
                        </>
                      ) : (
                        <span className="tiny dim">尚未配符</span>
                      )}
                    </span>

                    <span className="row" style={{ gap: 4 }}>
                      <label className="row tiny" style={{ gap: 4, cursor: "pointer" }} title="是否列入速度順序">
                        <input
                          type="checkbox"
                          checked={slot.inOrder}
                          onChange={(e) => updateSlot(slot.id, { inOrder: e.target.checked })}
                        />
                        順序
                      </label>
                      {result && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResultSlotId(slot.id)}>
                          配裝
                        </button>
                      )}
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggleSlotOpen(slot.id)}>
                        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />} 設定
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeSlot(slot.id)} title="刪除這個配裝格">
                        <Trash2 size={12} />
                      </button>
                    </span>
                  </div>

                  {open && (
                    <div className="rta-deck-config">
                      <div className="rta-deck-config-grid">
                        <div className="field">
                          <label>定位</label>
                          <select className="select" value={slot.role} onChange={(e) => setRole(slot, e.target.value as TeamRole)}>
                            {ROLE_OPTIONS.map((r) => (
                              <option key={r} value={r}>{TEAM_ROLE_LABELS[r]}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label>評分權重</label>
                          <NumberInput className="input mono" min={1} max={10} value={slot.weight} onChange={(v) => updateSlot(slot.id, { weight: v })} />
                        </div>
                        <div className="field">
                          <label>配符優先次序</label>
                          <NumberInput
                            className="input mono"
                            min={0}
                            max={30}
                            value={slot.priority}
                            onChange={(v) => updateSlot(slot.id, { priority: Math.max(0, Math.min(30, v)) })}
                            title="1 = 最優先；同時配多隻時，搶同一顆符文會先給優先次序前面的魔靈。0 = 未指定"
                          />
                        </div>
                        <div className="field">
                          <label>與前一隻速度差</label>
                          <div style={{ position: "relative" }}>
                            <NumberInput className="input mono" min={0} max={999} value={slot.gap} onChange={(v) => updateSlot(slot.id, { gap: v })} style={{ paddingRight: 26 }} />
                            <span style={{ position: "absolute", right: 9, top: 9, fontSize: 11, color: "var(--muted-2)" }}>速</span>
                          </div>
                        </div>
                      </div>

                      <div className="rta-deck-block">
                        <FocusEditor
                          value={slot.focus}
                          orderable
                          onChange={(focus) => updateSlot(slot.id, { focus })}
                        />
                        <div className="tiny dim" style={{ marginTop: 4 }}>
                          每個符文位置只會從最符合焦點的 15 顆符文裡挑；優先次序 1 的屬性最重要（速度放 1 就會先挑最快）。
                        </div>
                      </div>

                      <div className="rta-deck-block">
                        <div className="tiny dim" style={{ marginBottom: 4 }}>套裝</div>
                        <div className="rta-deck-sets">
                          <select className="select" value={slot.set4} onChange={(e) => updateSlot(slot.id, { set4: Number(e.target.value) })}>
                            <option value={0}>4 件套：不指定</option>
                            {FOUR_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}（4）</option>)}
                          </select>
                          {slot.set4 > 0 ? (
                            <select className="select" value={slot.set2} onChange={(e) => updateSlot(slot.id, { set2: Number(e.target.value) })}>
                              <option value={0}>2 件套：不指定</option>
                              {TWO_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}（2）</option>)}
                            </select>
                          ) : (
                            <>
                              <select className="select" value={slot.set2} onChange={(e) => updateSlot(slot.id, { set2: Number(e.target.value) })}>
                                <option value={0}>2 件套 A：不指定</option>
                                {TWO_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}（2）</option>)}
                              </select>
                              <select className="select" value={slot.set2b} onChange={(e) => updateSlot(slot.id, { set2b: Number(e.target.value) })}>
                                <option value={0}>2 件套 B：不指定</option>
                                {TWO_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}（2）</option>)}
                              </select>
                              <select className="select" value={slot.set2c} onChange={(e) => updateSlot(slot.id, { set2c: Number(e.target.value) })}>
                                <option value={0}>2 件套 C：不指定</option>
                                {TWO_SETS.map((s) => <option key={s.id} value={s.id}>{s.name}（2）</option>)}
                              </select>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="rta-deck-block">
                        <div className="tiny dim" style={{ marginBottom: 4 }}>2 / 4 / 6 號主屬性（每個位置最多選 2 個）</div>
                        <div className="rta-main-grid">
                          {([2, 4, 6] as const).map((n) => (
                            <div key={n} className="rta-main-row">
                              <span className="rta-main-label">{n} 號</span>
                              <select className="select" value={slot.mains[n]?.[0] ?? 0} onChange={(e) => setMain(slot, n, 0, Number(e.target.value))}>
                                {mainOptionsOf(n).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                              </select>
                              <select className="select" value={slot.mains[n]?.[1] ?? 0} onChange={(e) => setMain(slot, n, 1, Number(e.target.value))}>
                                <option value={0}>第二選擇：不限</option>
                                {mainOptionsOf(n).filter((o) => o.v !== 0).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rta-deck-block">
                        <div className="tiny dim" style={{ marginBottom: 4 }}>數值下限（0 = 不限；全部以面板數值計算，速度下限 = 面板速度；速度順序另外用戰鬥速度檢查）</div>
                        <div className="rta-min-grid">
                          {STAT_KEYS.map((key) => (
                            <label key={key} className="rta-min-field">
                              <span>{MIN_LABEL[key]}{STAT_META[key].suffix}</span>
                              <NumberInput
                                className="input mono"
                                min={0}
                                max={key === "hp" || key === "atk" || key === "def" ? 1_000_000 : 100_000}
                                value={slot.min[key] ?? 0}
                                onChange={(v) => setMin(slot, key, v)}
                                placeholder="0"
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      {result && (
                        <div className="rta-deck-result">
                          <div className="row between wrap" style={{ gap: 6 }}>
                            <span className="tiny dim">上次配符結果</span>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResultSlotId(slot.id)}>
                              查看符文
                            </button>
                          </div>
                          <div className="row wrap" style={{ gap: 8 }}>
                            <span className="chip muted">速度 <b className="mono">{slotSpeed?.battleSpd ?? result.stats.spd}</b></span>
                            <span className="chip muted">HP <b className="mono">{fmt(result.stats.hp)}</b></span>
                            <span className="chip muted">ATK <b className="mono">{fmt(result.stats.atk)}</b></span>
                            <span className="chip muted">DEF <b className="mono">{fmt(result.stats.def)}</b></span>
                            <span className="chip muted">EHP <b className="mono">{fmt(result.ehp)}</b></span>
                            <span className="chip muted">套裝 {Object.keys(sets).length > 0 ? setSummary(sets) : "—"}</span>
                          </div>
                          {result.notes.length > 0 && (
                            <div className="tiny" style={{ color: "var(--gold)", marginTop: 6 }}>⚠ {result.notes.join(" ")}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── 魔靈池挑選器 ─────────────────────────── */}
      {poolPicker && (
        <MonsterPickerModal
          title={`選擇常用魔靈（${deck.pool.length} / ${RTA_POOL_MAX}）`}
          entries={allEntries}
          multi
          pickedCount={deck.pool.length}
          footerLeft={`已選 ${deck.pool.length} / ${RTA_POOL_MAX} 隻`}
          onPick={(entry) => {
            const id = Number(entry.key);
            if (Number.isFinite(id)) addPoolUnit(id);
          }}
          onClose={() => setPoolPicker(false)}
        />
      )}

      {/* ── 格子專用挑選器（只能選常用池） ─────── */}
      {pickerSlotId && (
        <MonsterPickerModal
          title="從常用魔靈池選擇"
          entries={poolEntries}
          emptyText="常用魔靈池是空的，請先在「選擇魔靈」加入。"
          onPick={(entry) => {
            const id = Number(entry.key);
            if (Number.isFinite(id)) setSlotUnit(pickerSlotId, id);
          }}
          onClose={() => setPickerSlotId(null)}
        />
      )}

      {/* ── 點擊魔靈圖示：配裝條件 / 目前 RTA 配裝明細 ───────────────────── */}
      {detail && (
        <Modal title={`${unitLabel(detail.unit)} · 配裝條件／目前 RTA 配置`} onClose={() => setDetailUnitId(null)} width={900}>
          <div className="tabs" style={{ width: "fit-content", marginBottom: 12 }}>
            <button type="button" className={`tab ${wishTab === "wish" ? "active" : ""}`} onClick={() => setWishTab("wish")}>
              配裝條件
            </button>
            <button type="button" className={`tab ${wishTab === "current" ? "active" : ""}`} onClick={() => setWishTab("current")}>
              目前 RTA 配置
            </button>
          </div>
          <div style={{ display: wishTab === "wish" ? undefined : "none" }}>
            <RtaWishForm
              key={detail.unit.id}
              initialWish={wishes[detail.unit.id]}
              onSave={(cleaned) => saveWish(detail.unit.id, cleaned)}
              onClear={() => clearWish(detail.unit.id)}
            />
          </div>
          <div style={{ display: wishTab === "current" ? undefined : "none" }}>
          <MonsterPanel
            monster={detail.monster}
            base={detail.view.base}
            stats={detail.view.stats}
            stars={detail.unit.stars}
            level={detail.unit.level}
            artifacts={detail.view.artifacts}
            badge={<TickBadge spd={detail.view.stats.spd} rta />}
            name={unitLabel(detail.unit)}
          />

          {/* 點魔靈面板 → 調整面板附加速度，戰鬥速度與排序即時重算 */}
          {detailSpeed && (
            <div className="rta-speed-box" style={{ marginTop: 10 }}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <div className="card-title">面板附加速度（符文＋套裝）</div>
                <span className="tiny dim">修改後立即重算戰鬥速度與常用魔靈池排序</span>
              </div>
              <div className="row wrap" style={{ gap: 12, marginTop: 8, alignItems: "flex-end" }}>
                <label className="col tiny" style={{ gap: 3 }}>
                  <span className="dim">附加速度</span>
                  <span className="row" style={{ gap: 4 }}>
                    <NumberInput
                      className="input mono"
                      min={0}
                      max={999}
                      step={1}
                      value={detailSpeed.addSpd}
                      onChange={(v) => setPoolPanelSpeed(detailSpeed, v)}
                      style={{ width: 84 }}
                      title={`目前計算值 ${detailSpeed.runeAddSpd}；修改後會以 ${detailSpeed.addSpd} 計算面板速度與戰鬥速度`}
                    />
                    <span className="dim">速</span>
                  </span>
                </label>
                {detailSpeed.panelAdjust !== 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setPoolPanelSpeed(detailSpeed, detailSpeed.runeAddSpd)}
                    title="清除手動調整，回到符文與套裝算出的附加速度"
                  >
                    <RotateCcw size={11} /> 還原計算值（{detailSpeed.runeAddSpd}）
                  </button>
                )}
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className="chip muted">基礎 <b className="mono">{detailSpeed.baseSpd}</b></span>
                  <span className="chip">面板 <b className="mono">{detailSpeed.panelSpd}</b></span>
                  <span className="chip gold">戰鬥 <b className="mono">{detailSpeed.finalSpd}</b></span>
                  <span className="chip muted">建築 {detailSpeed.towerPct}% · 隊長 {detailSpeed.leaderPct}%</span>
                  {detailSpeedRank > 0 && (
                    <span className="chip gold">常用池第 {detailSpeedRank} / {poolRows.length}</span>
                  )}
                </div>
              </div>
              {detailSpeed.panelAdjust !== 0 && (
                <div className="tiny gold" style={{ marginTop: 6 }}>
                  面板附加速度手動 {detailSpeed.panelAdjust > 0 ? "+" : ""}
                  {detailSpeed.panelAdjust}；只影響本工具的速度計算與排序，不會改寫遊戲存檔。
                </div>
              )}
            </div>
          )}

          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            <span className="chip gold">{detail.monster.nat}★ 原生</span>
            <span className="chip muted">RTA 獨立配裝</span>
            {detail.view.runes.length > 0 && (() => {
              const ids = detail.view.runes.map((r) => r.id);
              const allExcluded = ids.every((id) => excludedSet.has(id));
              return (
                <button
                  type="button"
                  className={`btn btn-sm ${allExcluded ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => {
                    setRuneFlag("excluded", ids, !allExcluded);
                    notify(
                      allExcluded
                        ? `已取消排除 ${ids.length} 顆符文`
                        : `已排除這 ${ids.length} 顆 RTA 符文，之後配符不會使用`,
                    );
                  }}
                  title="把目前 RTA 配裝的符文設為「排除」；之後一鍵配符（RTA、配符、一鍵配隊）都不會使用這些符文"
                >
                  <Trash2 size={12} /> {allExcluded ? "取消排除這組符文" : "排除這組符文（配符不使用）"}
                </button>
              );
            })()}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={deck.slots.length >= RTA_SLOTS_MAX || deck.slots.some((s) => s.unitId === detail.unit.id)}
              onClick={() => {
                addSlot(detail.unit.id);
                setDetailUnitId(null);
              }}
            >
              <Plus size={12} /> 加入配裝格
            </button>
          </div>

          <div className="row between" style={{ marginTop: 18, marginBottom: 8 }}>
            <div className="card-title">目前 RTA 符文</div>
            <span className="tiny dim">
              {detail.view.runes.length}/6 ·{" "}
              {detail.view.runes.length > 0 ? setSummary(setsOf(detail.view.runes)) : "未配置"}
            </span>
          </div>
          {detail.view.runes.length === 0 ? (
            <div className="empty tiny">這隻魔靈目前沒有 RTA 符文配置</div>
          ) : (
            <RuneBoard
              runes={detail.view.runes}
              renderRune={(r: Rune) => (
                <RuneCard
                  rune={r}
                  owner={unitLabel(detail.unit)}
                  usage={{ deck: false, rta: true }}
                  locked={lockedSet.has(r.id)}
                  excluded={excludedSet.has(r.id)}
                  onToggleLock={() => toggleRuneFlag("locked", r.id)}
                  onToggleExclude={() => toggleRuneFlag("excluded", r.id)}
                />
              )}
            />
          )}

          <div className="row between" style={{ marginTop: 18, marginBottom: 8 }}>
            <div className="card-title">目前 RTA 神器</div>
            <span className="tiny dim">{detail.view.artifacts.length} / 2</span>
          </div>
          {detail.view.artifacts.length === 0 ? (
            <div className="empty tiny">這隻魔靈目前沒有 RTA 神器配置</div>
          ) : (
            <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
              {detail.view.artifacts.map((a: Artifact) => (
                <ArtifactCard key={a.id} artifact={a} owner={unitLabel(detail.unit)} />
              ))}
            </div>
          )}
          <div className="tiny dim" style={{ marginTop: 12, lineHeight: 1.6 }}>
            目前配置來自存檔的 <span className="mono">world_arena_rune_equip_list</span> /{" "}
            <span className="mono">world_arena_artifact_equip_list</span>。配符組合按「套用這組」後，這裡會顯示本工具模擬的
            RTA 配裝（只存在本工具，不會改寫遊戲存檔）。按上面的「排除這組符文」可以讓之後的配符不再使用這些符文。
          </div>
          </div>
        </Modal>
      )}

      {/* ── 新增 RTA Deck：多選魔靈 ───────────────── */}
      {newDeckOpen && (
        <RtaDeckNewModal
          entries={allEntries}
          favorites={favorites}
          initial={[]}
          max={RTA_POOL_MAX}
          defaultName={`RTA Deck ${library.decks.length + 1}`}
          onClose={() => setNewDeckOpen(false)}
          onCreate={createNewDeck}
        />
      )}

      {/* ── 配裝條件計算結果的符文配置 ───────────────── */}
      {wishResultUnit && wishResultMonster && wishResultBase && wishResultStats && (
        <MonsterDetailModal
          key={wishResultUnit.unitId}
          title={`${wishResultUnit.name} · 條件配符結果`}
          monster={wishResultMonster}
          base={wishResultBase}
          stats={wishResultStats}
          stars={wishResultUnitInfo?.stars ?? 6}
          level={wishResultUnitInfo?.level ?? 40}
          runes={wishResultRunes}
          artifacts={wishResultArtifacts}
          badge={<TickBadge spd={wishResultStats.spd} rta />}
          unitName={wishResultUnit.name}
          ownerName={wishResultUnitInfo ? unitLabel(wishResultUnitInfo) : wishResultUnit.name}
          extraChips={
            <>
              <span className={`chip ${wishResultUnit.status === "ok" ? "green" : wishResultUnit.status === "partial" ? "gold" : "red"}`}>
                {WISH_STATUS_LABEL[wishResultUnit.status]}
              </span>
              {viewedWishes[wishResultUnit.unitId] && (
                <span className="chip muted" title={wishConditionTitle(viewedWishes[wishResultUnit.unitId])}>
                  條件：{rtaWishSetSummary(viewedWishes[wishResultUnit.unitId])} · {rtaWishMainSummary(viewedWishes[wishResultUnit.unitId])}
                </span>
              )}
              {wishResultUnit.misses.length > 0 && (
                <span className="chip gold" title={wishResultUnit.misses.map(wishMissText).join("；")}>
                  ⚠ {wishResultUnit.misses.map(wishMissText).join("；")}
                </span>
              )}
              {wishResultUnit.stats && (
                <span className="chip gold">
                  面板速度 <b className="mono">{fmt(wishResultUnit.stats.spd)}</b>
                </span>
              )}
            </>
          }
          note={
            wishResultUnit.standaloneOk
              ? "這是與其他魔靈同時分配（符文不重複）後，這隻配到的符文配置；上方數值為 RTA 面板（符文＋神器，不含速度建築與隊長技），本工具模擬不會改寫遊戲存檔。"
              : "這隻在不考慮其他魔靈時單獨測試就已經做不到，這裡顯示最接近條件的配法供參考；它沒有佔用其他魔靈的符文。"
          }
          onClose={() => setWishRuneUnitId(null)}
          width={860}
        />
      )}

      {/* ── 組合的符文配置明細 ───────────────────── */}
      {comboDetailPlan && (
        <Modal
          title={`配符組合 #${comboRowsShown.findIndex((r) => r.plan.index === comboDetailPlan.index) + 1 || comboDetailPlan.index}${comboSlots.length > 1 ? ` · ${comboSlots.length} 隻` : ""}`}
          onClose={() => setComboDetailId(null)}
          width={900}
        >
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="chip gold">組合分數 {comboDetailPlan.score || "—"}</span>
            <span className="chip muted">平均效率 {comboDetailPlan.totalEff}%</span>
            <span className="chip muted">平均焦點 {comboDetailPlan.focusFit}%</span>
            {comboDetailPlan.gaps.length > 0 && (
              <span className={`chip ${comboDetailPlan.gapsOk ? "green" : "red"}`}>
                速度差 {comboDetailPlan.gaps.map((g) => g.actual).join(" / ")}
              </span>
            )}
            {comboDetailPlan.notes.length > 0 && (
              <span className="chip gold" title={comboDetailPlan.notes.join(" ")}>⚠ {comboDetailPlan.notes[0]}</span>
            )}
          </div>

          {comboDetailCells.map((cell, i) => {
            const m = cell.member;
            if (!m) return null;
            const setText = Object.keys(cell.sets).length > 0 ? setSummary(cell.sets) : "—";
            return (
              <div key={cell.slot.id} style={{ marginTop: i === 0 ? 14 : 22 }}>
                <div className="row between wrap" style={{ gap: 8, alignItems: "center" }}>
                  <div className="row" style={{ gap: 7, minWidth: 0 }}>
                    <span className="build-rank">{i + 1}</span>
                    <MonsterIcon id={cell.monster?.id ?? 0} size={30} />
                    <span className="col" style={{ gap: 0, minWidth: 0 }}>
                      <b>{labelOf(cell.unit)}</b>
                      <span className="tiny dim">
                        {TEAM_ROLE_LABELS[cell.slot.role]} · 速度順序第 {i + 1} 隻
                        {cell.slot.priority > 0 && ` · 配符優先 ${cell.slot.priority}`}
                      </span>
                    </span>
                  </div>
                  <span className="tiny dim">{cell.runes.length}/6 · {setText}</span>
                </div>

                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  <span
                    className="chip muted"
                    title={`面板速度 ${Math.round(m.stats.panelSpd ?? m.stats.spd)}（基礎速度 + 符文 / 套裝）`}
                  >
                    面板速度 <b className="mono">{Math.round(m.stats.panelSpd ?? m.stats.spd)}</b>
                  </span>
                  <span className="chip gold">戰鬥速度 <b className="mono">{Math.round(m.stats.spd)}</b></span>
                  <span className="chip muted">HP {fmt(m.stats.hp)}</span>
                  <span className="chip muted">ATK {fmt(m.stats.atk)}</span>
                  <span className="chip muted">DEF {fmt(m.stats.def)}</span>
                  <span className="chip muted">EHP {fmt(m.ehp)}</span>
                  <span className="chip muted">暴率 {Math.round(m.stats.cr)}%</span>
                  <span className="chip muted">暴傷 {Math.round(m.stats.cd)}%</span>
                  <span className="chip muted">抵抗 {Math.round(m.stats.res)}%</span>
                  <span className="chip muted">命中 {Math.round(m.stats.acc)}%</span>
                  <span className="chip muted">效率 {Math.round(m.eff * 10) / 10}%</span>
                </div>

                {cell.runes.length === 0 ? (
                  <div className="empty tiny" style={{ marginTop: 8 }}>這隻在這組組合裡沒有符文</div>
                ) : (
                  <div style={{ marginTop: 8 }}>
                    <RuneBoard
                      runes={cell.runes}
                      renderRune={(r: Rune) => (
                        <RuneCard
                          rune={r}
                          owner={ownerOfRune(r)}
                          usage={usageOfRune(r)}
                          locked={lockedSet.has(r.id)}
                          excluded={excludedSet.has(r.id)}
                          onToggleLock={() => toggleRuneFlag("locked", r.id)}
                          onToggleExclude={() => toggleRuneFlag("excluded", r.id)}
                        >
                          <span className="tiny dim">組合目標：{labelOf(cell.unit)}</span>
                        </RuneCard>
                      )}
                    />
                  </div>
                )}
              </div>
            );
          })}

          <div className="row between wrap" style={{ gap: 8, marginTop: 18 }}>
            <span className="tiny dim">
              按「套用這組」會把符文套用到下方配裝格，並記成這些魔靈的 RTA 配裝（本工具模擬，不會改寫遊戲存檔）。
            </span>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setComboDetailId(null)}>
                關閉
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  applyCombo(comboDetailPlan);
                  setComboDetailId(null);
                }}
              >
                <Check size={13} /> 套用這組
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── 配符結果符文明細 ────────────────────── */}
      {detailResult && detailResultSlot && (
        <Modal
          title={`${labelOf(detailResultUnit)} · RTA Deck 配裝結果`}
          onClose={() => setResultSlotId(null)}
          width={860}
        >
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="chip gold">速度 <b className="mono">{detailResultSpeed || detailResult.stats.spd}</b></span>
            <span className="chip muted">HP {fmt(detailResult.stats.hp)}</span>
            <span className="chip muted">ATK {fmt(detailResult.stats.atk)}</span>
            <span className="chip muted">DEF {fmt(detailResult.stats.def)}</span>
            <span className="chip muted">EHP {fmt(detailResult.ehp)}</span>
            <span className="chip muted">效率 {Math.round(detailResult.eff * 10) / 10}%</span>
            <span className="chip muted">套裝 {setSummary(setsOf(detailResultRunes))}</span>
            {detailResult.notes.length > 0 && <span className="chip gold">⚠ {detailResult.notes[0]}</span>}
          </div>
          <div className="row between" style={{ marginTop: 18, marginBottom: 8 }}>
            <div className="card-title">符文</div>
            <span className="tiny dim">{detailResultRunes.length} / 6</span>
          </div>
          {detailResultRunes.length === 0 ? (
            <div className="empty tiny">沒有符文</div>
          ) : (
            <RuneBoard
              runes={detailResultRunes}
              renderRune={(r: Rune) => (
                <RuneCard
                  rune={r}
                  owner={ownerOfRune(r)}
                  usage={usageOfRune(r)}
                  locked={lockedSet.has(r.id)}
                  excluded={excludedSet.has(r.id)}
                  onToggleLock={() => toggleRuneFlag("locked", r.id)}
                  onToggleExclude={() => toggleRuneFlag("excluded", r.id)}
                >
                  <span className="tiny dim">組合目標：{labelOf(detailResultUnit)}</span>
                </RuneCard>
              )}
            />
          )}
          <div className="tiny dim" style={{ marginTop: 12, lineHeight: 1.6 }}>
            這是本頁的模擬結果，不會修改遊戲存檔或 RTA 目前配裝。若要實際換裝，請在遊戲中操作。
          </div>
        </Modal>
      )}
    </div>
  );
}

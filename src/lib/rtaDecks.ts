/**
 * RTA Deck 清單（多個具名 Deck）：
 * 每個存檔可以建立多個 RTA Deck，各自保存常用魔靈池、配裝條件、配裝格與結果；
 * 資料存在 localStorage 的 `${storageKey}:decks:v1`，第一次使用時會把舊版單一 Deck 搬進來。
 */
import { createEmptyDeck, loadRtaDeck, normalizeRtaDeckState, type RtaDeckState } from "./rtaDeck";

export const RTA_DECK_LIBRARY_VERSION = 1;
export const RTA_DECK_LIBRARY_SUFFIX = ":decks:v1";
export const RTA_DECK_NAME_MAX = 40;
export const RTA_DECK_DEFAULT_NAME = "我的 RTA Deck";

export interface RtaDeckEntry {
  id: string;
  name: string;
  deck: RtaDeckState;
  createdAt: number;
  updatedAt: number;
}

export interface RtaDeckLibrary {
  version: number;
  activeId: string;
  decks: RtaDeckEntry[];
}

/** 把使用者輸入的名稱整理乾淨；空名稱時用 fallback（再空就用預設名稱）。 */
export function sanitizeRtaDeckName(value: unknown, fallback = RTA_DECK_DEFAULT_NAME): string {
  const text = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, RTA_DECK_NAME_MAX);
  if (text) return text;
  const fb = String(fallback ?? "").trim().slice(0, RTA_DECK_NAME_MAX);
  return fb || RTA_DECK_DEFAULT_NAME;
}

let deckSeq = 1;
export function newRtaDeckId(): string {
  return `deck_${Date.now().toString(36)}_${deckSeq++}_${Math.random().toString(36).slice(2, 6)}`;
}

/** 建立只有一個空白 Deck 的清單（帳號尚未有任何資料時使用）。 */
export function createEmptyRtaDeckLibrary(): RtaDeckLibrary {
  const now = Date.now();
  const id = newRtaDeckId();
  return {
    version: RTA_DECK_LIBRARY_VERSION,
    activeId: id,
    decks: [{ id, name: RTA_DECK_DEFAULT_NAME, deck: createEmptyDeck(), createdAt: now, updatedAt: now }],
  };
}

function libraryStorageKey(storageKey: string): string {
  return `${storageKey}${RTA_DECK_LIBRARY_SUFFIX}`;
}

/** 把原始 JSON（本機或雲端）整理成合法的 RtaDeckLibrary；沒有有效 Deck 時回傳 null */
export function parseRtaDeckLibrary(rawInput: unknown): RtaDeckLibrary | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const raw = rawInput as Partial<RtaDeckLibrary>;
  if (!Array.isArray(raw.decks)) return null;
  const seen = new Set<string>();
  const now = Date.now();
  const decks: RtaDeckEntry[] = [];
  for (const item of raw.decks) {
    if (!item || typeof item !== "object") continue;
    const rawDeck = item as Partial<RtaDeckEntry>;
    const id = typeof rawDeck.id === "string" && rawDeck.id ? rawDeck.id : newRtaDeckId();
    if (seen.has(id)) continue;
    seen.add(id);
    decks.push({
      id,
      name: sanitizeRtaDeckName(rawDeck.name),
      deck: normalizeRtaDeckState(rawDeck.deck),
      createdAt: Number(rawDeck.createdAt) || now,
      updatedAt: Number(rawDeck.updatedAt) || now,
    });
  }
  if (decks.length === 0) return null;
  const activeId =
    typeof raw.activeId === "string" && decks.some((d) => d.id === raw.activeId) ? raw.activeId : decks[0].id;
  return { version: RTA_DECK_LIBRARY_VERSION, activeId, decks };
}

/** 讀取某個存檔的 RTA Deck 清單；沒有清單時把舊版單一 Deck 轉成第一個 Deck。 */
export function loadRtaDeckLibrary(storageKey: string): RtaDeckLibrary {
  if (typeof localStorage === "undefined") return createEmptyRtaDeckLibrary();
  try {
    const text = localStorage.getItem(libraryStorageKey(storageKey));
    if (text) {
      const parsed = parseRtaDeckLibrary(JSON.parse(text));
      if (parsed) return parsed;
    }
  } catch {
    /* 壞資料 → 嘗試舊版單一 Deck */
  }
  // 舊版（單一 RTA Deck）遷移成第一個 Deck；沒有舊資料就建立空白 Deck
  const now = Date.now();
  const legacy = loadRtaDeck(storageKey);
  const id = newRtaDeckId();
  const library: RtaDeckLibrary = {
    version: RTA_DECK_LIBRARY_VERSION,
    activeId: id,
    decks: [{ id, name: RTA_DECK_DEFAULT_NAME, deck: legacy, createdAt: now, updatedAt: now }],
  };
  saveRtaDeckLibrary(storageKey, library);
  return library;
}

export function saveRtaDeckLibrary(storageKey: string, library: RtaDeckLibrary): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(libraryStorageKey(storageKey), JSON.stringify(library));
  } catch {
    // 忽略容量不足等錯誤；下一次操作會再嘗試
  }
}

/** 目前選中的 Deck（activeId 找不到時退回第一個）。 */
export function activeRtaDeckEntry(library: RtaDeckLibrary): RtaDeckEntry {
  return library.decks.find((d) => d.id === library.activeId) ?? library.decks[0];
}

const entryTime = (entry: RtaDeckEntry): number =>
  Math.max(Number(entry.updatedAt) || 0, Number(entry.createdAt) || 0);

function isPristineEntry(entry: RtaDeckEntry): boolean {
  const deck = entry.deck;
  return (
    entry.name === RTA_DECK_DEFAULT_NAME &&
    deck.pool.length === 0 &&
    deck.slots.length === 0 &&
    Object.keys(deck.wishes ?? {}).length === 0 &&
    Object.keys(deck.results ?? {}).length === 0 &&
    (deck.wishSavedPlans?.length ?? 0) === 0
  );
}

function isPristineLibrary(library: RtaDeckLibrary): boolean {
  return library.decks.length === 1 && isPristineEntry(library.decks[0]);
}

/**
 * 合併本機與雲端的 RTA Deck 清單（跨裝置同步用）：
 * - 本機還是全新空白清單時，直接採用雲端清單（讓另一台裝置新增的 Deck 出現在這台）。
 * - 同一個 Deck id 以 updatedAt 較新的一方為準；兩邊獨有的 Deck 都保留。
 * - activeId 優先維持本機目前選中的 Deck。
 */
export function mergeRtaDeckLibraries(local: RtaDeckLibrary, remote: RtaDeckLibrary | null): RtaDeckLibrary {
  if (!remote || remote.decks.length === 0) return local;
  if (!local || local.decks.length === 0) return remote;
  if (isPristineLibrary(local)) return remote;
  if (isPristineLibrary(remote)) return local;
  const remoteById = new Map(remote.decks.map((d) => [d.id, d]));
  const out: RtaDeckEntry[] = [];
  const seen = new Set<string>();
  for (const l of local.decks) {
    const r = remoteById.get(l.id);
    seen.add(l.id);
    out.push(r && entryTime(r) > entryTime(l) ? r : l);
  }
  for (const r of remote.decks) if (!seen.has(r.id)) out.push(r);
  let activeId = local.activeId;
  if (!out.some((d) => d.id === activeId)) activeId = remote.activeId;
  if (!out.some((d) => d.id === activeId)) activeId = out[0].id;
  return { version: RTA_DECK_LIBRARY_VERSION, activeId, decks: out };
}

/** GET /api/rta-decks?key=...：讀取這個存檔在雲端的 RTA Deck 清單（沒有資料時回傳 null） */
export async function pullRtaDeckLibrary(key: string): Promise<RtaDeckLibrary | null> {
  const res = await fetch(`/api/rta-decks?key=${encodeURIComponent(key)}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`讀取雲端 RTA Deck 失敗（HTTP ${res.status}）`);
  const data = (await res.json().catch(() => ({}))) as { library?: unknown };
  return parseRtaDeckLibrary(data.library);
}

/** PUT /api/rta-decks?key=...：把這個存檔的 RTA Deck 清單備份到雲端 */
export async function pushRtaDeckLibrary(key: string, library: RtaDeckLibrary): Promise<void> {
  const res = await fetch(`/api/rta-decks?key=${encodeURIComponent(key)}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ library }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `儲存雲端 RTA Deck 失敗（HTTP ${res.status}）`);
  }
}

/**
 * 會員頁面功能開放設定。
 *
 * - 角色只有兩種：會員（user）與管理員（admin）。
 * - 管理員一律可以使用全部頁面，也只有管理員能看到「後台」。
 * - 會員能看到哪些頁面由管理員在後台「功能開放」決定，設定存在 D1 settings.member_features。
 * - 「匯入」與「設定」是核心頁面，永遠開放給會員，不受開關影響。
 */

export interface FeatureDef {
  key: string;
  label: string;
  desc: string;
}

/** 永遠開放給會員的核心頁面（不列入後台開關） */
export const CORE_FEATURES = ["import", "settings"] as const;

/** 後台頁面只給管理員 */
export const ADMIN_FEATURES = ["admin"] as const;

/** 後台可開關的會員頁面（與 App.tsx 的 RouteKey 對應；順序即後台顯示順序） */
export const MEMBER_FEATURE_CATALOG: FeatureDef[] = [
  { key: "overview", label: "總覽", desc: "帳號總覽、平均效率與最高效率符文" },
  { key: "bestiary", label: "魔靈圖鑑", desc: "全魔靈技能、屬性、隊長技與效果篩選" },
  { key: "speedtick", label: "Speed Tick", desc: "Speed Tick 計算器（不需匯入存檔）" },
  { key: "follow-speed", label: "接速計算", desc: "接速最低速度計算（不需匯入存檔）" },
  { key: "optimizer", label: "配符", desc: "一鍵配符（以 Tick 或面板速度為條件）" },
  { key: "team-opt", label: "一鍵配隊", desc: "多隊聯合配符、不重複分配" },
  { key: "builds", label: "儲存庫", desc: "預設隊與配裝收藏" },
  { key: "decks", label: "預設隊", desc: "遊戲內 deck_list 與防守隊" },
  { key: "summonlog", label: "魔靈召喚記錄", desc: "原生 4／5★ 魔靈取得時間軸" },
  { key: "runes", label: "符文", desc: "符文倉庫、SWOP 效率、排序與篩選" },
  { key: "enchant", label: "精煉／精魔建議", desc: "寶石與磨石精煉建議" },
  { key: "artifacts", label: "神器", desc: "神器倉庫" },
  { key: "artifact-ad", label: "神器追傷", desc: "神器追加傷害計算器" },
  { key: "artifact-reduction", label: "減傷統計", desc: "神器屬性減傷統計" },
  { key: "damage-compare", label: "傷害比較", desc: "兩套配裝傷害比較" },
  { key: "rta", label: "RTA", desc: "RTA 世界競技場配裝與速度排行" },
  { key: "siege", label: "據點戰模擬", desc: "據點戰錦標賽模擬器" },
  { key: "worldboss-advice", label: "世界王建議", desc: "世界王 60 隻水系魔靈與配裝建議" },
  { key: "guild", label: "公會", desc: "公會成員資料與據點戰紀錄" },
];

/** 預設開放給會員的頁面（後台「重設預設」會回到這份清單） */
export const DEFAULT_MEMBER_FEATURES = [
  "overview",
  "bestiary",
  "speedtick",
  "follow-speed",
  "optimizer",
  "team-opt",
  "builds",
  "decks",
  "summonlog",
] as const;

const ALLOWED_MEMBER_FEATURES = new Set(MEMBER_FEATURE_CATALOG.map((f) => f.key));

/** 把後端或舊資料傳來的功能清單正規化：只保留可開關的頁面、去重；不是陣列時用預設 */
export function normalizeMemberFeatures(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_MEMBER_FEATURES];
  const out: string[] = [];
  for (const value of input) {
    if (typeof value === "string" && ALLOWED_MEMBER_FEATURES.has(value) && !out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * 這個頁面能不能使用。
 * - 「admin」只給管理員。
 * - 管理員一律可以使用所有頁面。
 * - 「import / settings」永遠開放。
 * - 其他頁面看會員功能清單（未提供時使用預設清單）。
 */
export function canUseFeature(
  feature: string,
  isAdmin = false,
  memberFeatures?: readonly string[] | null,
): boolean {
  if (feature === "admin") return isAdmin;
  if (isAdmin) return true;
  if ((CORE_FEATURES as readonly string[]).includes(feature)) return true;
  const allowed = memberFeatures == null ? DEFAULT_MEMBER_FEATURES : memberFeatures;
  return allowed.includes(feature);
}

/**
 * 會員功能開放設定（與 src/lib/features.ts 的 MEMBER_FEATURE_CATALOG 對應）。
 * 存在 D1 settings 表的 member_features（JSON 字串陣列）；缺少或格式錯誤時使用預設清單。
 */
export const MEMBER_FEATURE_KEYS = [
  "overview",
  "bestiary",
  "speedtick",
  "follow-speed",
  "optimizer",
  "team-opt",
  "builds",
  "decks",
  "summonlog",
  "runes",
  "enchant",
  "artifacts",
  "artifact-ad",
  "artifact-reduction",
  "damage-compare",
  "rta",
  "siege",
  "worldboss-advice",
  "guild",
] as const;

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

const ALLOWED = new Set<string>(MEMBER_FEATURE_KEYS);

/** 只保留已知頁面並去重；不是陣列時回傳預設清單（空陣列代表全部關閉，會保留） */
export function normalizeMemberFeatures(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_MEMBER_FEATURES];
  const out: string[] = [];
  for (const value of input) {
    if (typeof value === "string" && ALLOWED.has(value) && !out.includes(value)) out.push(value);
  }
  return out;
}

export async function loadMemberFeatures(db: D1Database): Promise<string[]> {
  try {
    const row = await db.prepare("SELECT v FROM settings WHERE k = 'member_features'").first<{ v: string }>();
    if (!row) return [...DEFAULT_MEMBER_FEATURES];
    return normalizeMemberFeatures(JSON.parse(row.v));
  } catch {
    return [...DEFAULT_MEMBER_FEATURES];
  }
}

export async function saveMemberFeatures(db: D1Database, features: string[]): Promise<string[]> {
  const next = normalizeMemberFeatures(features);
  await db
    .prepare(
      "INSERT INTO settings (k, v) VALUES ('member_features', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
    )
    .bind(JSON.stringify(next))
    .run();
  return next;
}

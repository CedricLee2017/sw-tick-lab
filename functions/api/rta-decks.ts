import type { Env } from "../../server/env";
import { bad, json, sameOrigin } from "../../server/http";
import { currentUser } from "../../server/auth";

/** RTA Deck 清單跨裝置備份：存在 R2 的 rta-decks/u{userId}/{accountKey}.json */
const MAX_BYTES = 2 * 1024 * 1024;

function cleanKey(raw: string | null): string {
  const key = (raw ?? "").trim();
  if (!key || key.length > 120) return "";
  if (/[\u0000-\u001f\u007f]/.test(key)) return "";
  return key;
}

function objectKey(userId: number, key: string): string {
  return `rta-decks/u${userId}/${encodeURIComponent(key)}.json`;
}

/** GET /api/rta-decks?key=...：讀取這個存檔在雲端的 RTA Deck 清單 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await currentUser(request, env);
  if (!user) return bad(401, "請先登入");
  if (!env.SAVES) return bad(503, "雲端儲存庫尚未設定");
  const key = cleanKey(new URL(request.url).searchParams.get("key"));
  if (!key) return bad(400, "缺少存檔識別 key");

  try {
    const object = await env.SAVES.get(objectKey(user.id, key));
    if (!object) return json({ library: null, updatedAt: null });
    const text = await object.text();
    let library: unknown = null;
    try {
      const parsed = JSON.parse(text) as { library?: unknown } | null;
      library = parsed && typeof parsed === "object" ? parsed.library ?? null : null;
    } catch {
      library = null;
    }
    const updatedAt = object.uploaded ? object.uploaded.getTime() : null;
    return json({ library, updatedAt });
  } catch (err) {
    console.error("read rta decks failed", err instanceof Error ? err.message : err);
    return bad(502, "讀取雲端 RTA Deck 失敗");
  }
};

/** PUT /api/rta-decks?key=...：覆寫這個存檔在雲端的 RTA Deck 清單 */
export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");

  const user = await currentUser(request, env);
  if (!user) return bad(401, "請先登入");
  if (!env.SAVES) return bad(503, "雲端儲存庫尚未設定");
  const key = cleanKey(new URL(request.url).searchParams.get("key"));
  if (!key) return bad(400, "缺少存檔識別 key");

  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) return bad(413, "RTA Deck 資料太大");

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return bad(400, "內容不正確");
  }
  const library =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { library?: unknown }).library : null;
  if (!library || typeof library !== "object" || Array.isArray(library)) return bad(400, "內容不正確");

  try {
    const body = JSON.stringify({ library, savedAt: Math.floor(Date.now() / 1000) });
    if (body.length > MAX_BYTES) return bad(413, "RTA Deck 資料太大");
    await env.SAVES.put(objectKey(user.id, key), body, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { userId: String(user.id) },
    });
    return json({ ok: true });
  } catch (err) {
    console.error("write rta decks failed", err instanceof Error ? err.message : err);
    return bad(502, "儲存雲端 RTA Deck 失敗");
  }
};

import type { Env } from "../../server/env";
import { bad, json, sameOrigin } from "../../server/http";
import { currentUser } from "../../server/auth";
import {
  REQUIRED_GUILD,
  extractSaveMeta,
  guildAllowed,
  saveFreshness,
} from "../../server/uploadPolicy";

const MAX_BYTES = 25 * 1024 * 1024;
const DAILY_LIMIT = 30;

function safeName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "save.json";
  // 保留中文與空白，只清掉路徑／控制字元；開頭的點避免變成隱藏檔或 ".."。
  const cleaned = base
    .replace(/[\u0000-\u001f<>:"|?*]+/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  const withExt = cleaned.toLowerCase().endsWith(".json") ? cleaned : `${cleaned || "save"}.json`;
  return withExt.slice(0, 120);
}

/** 標頭值由前端 encodeURIComponent 送出；舊版沒解碼就直接存進 D1。 */
function decodeHeader(raw: string | null): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 保留中文，只去掉 R2 key 不能出現的路徑／控制字元。 */
function safeSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 60);
}

function stamp(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
}

interface MyUploadRow {
  id: number;
  file_name: string;
  size: number;
  wizard: string | null;
  guild: string | null;
  monster_count: number | null;
  rune_count: number | null;
  created_at: number;
  source_time: number | null;
  review_status: string | null;
  review_note: string | null;
}

/**
 * GET /api/uploads?limit=&offset=
 * 目前登入會員自己的上傳紀錄（新到舊），用來顯示「雲端存檔」。
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await currentUser(request, env);
  if (!user) return bad(401, "請先登入");

  const url = new URL(request.url);
  const raw = Number(url.searchParams.get("limit") ?? 10);
  const limit = Number.isFinite(raw) ? Math.min(30, Math.max(1, Math.floor(raw))) : 10;
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  const offset = Number.isFinite(rawOffset) ? Math.min(100_000, Math.max(0, Math.floor(rawOffset))) : 0;

  try {
    const rows = await env.DB.prepare(
      `SELECT id, file_name, size, wizard, guild, monster_count, rune_count, created_at,
              source_time, review_status, review_note
       FROM uploads
       WHERE user_id = ?1 AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT ?2 OFFSET ?3`,
    )
      .bind(user.id, limit, offset)
      .all<MyUploadRow>();

    return json({
      uploads: (rows.results ?? []).map((row) => ({
        ...row,
        wizard: decodeHeader(row.wizard),
      })),
    });
  } catch (err) {
    console.error("list uploads failed", err instanceof Error ? err.message : err);
    return bad(502, "讀取雲端存檔失敗");
  }
};

/**
 * POST /api/uploads
 * 把原始 JSON 串流寫進 R2，並在 D1 記一筆。
 * 選填標頭：x-sw-file-name / x-sw-wizard / x-sw-monsters / x-sw-runes
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");

  const user = await currentUser(request, env);
  if (!user) return bad(401, "請先登入");
  if (!env.SAVES) return bad(503, "上傳服務尚未設定完成");

  const size = Number(request.headers.get("content-length") ?? 0);
  if (!size) return bad(411, "缺少檔案大小");
  if (size > MAX_BYTES) return bad(413, `檔案超過 ${Math.round(MAX_BYTES / 1024 / 1024)}MB`);
  if (!request.body) return bad(400, "沒有檔案內容");

  const since = Math.floor(Date.now() / 1000) - 86400;
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM uploads WHERE user_id = ?1 AND created_at >= ?2 AND deleted_at IS NULL")
    .bind(user.id, since)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= DAILY_LIMIT) return bad(429, "今天上傳次數已達上限，請明天再試");

  let name = "save.json";
  try {
    name = safeName(decodeURIComponent(request.headers.get("x-sw-file-name") ?? "save.json"));
  } catch {
    /* 保留預設檔名 */
  }

  const now = Math.floor(Date.now() / 1000);

  let text: string;
  try {
    text = await request.text();
  } catch {
    return bad(400, "讀取檔案內容失敗");
  }
  if (!text.trim()) return bad(400, "沒有檔案內容");

  // 從 JSON 內容判斷遊戲 ID、公會與匯出時間（不信任前端標頭）
  const meta = extractSaveMeta(text);
  const headerWizardId = Number(request.headers.get("x-sw-wizard-id") ?? "");
  const wizardId =
    meta.wizardId ?? (Number.isInteger(headerWizardId) && headerWizardId > 0 ? headerWizardId : null);
  const wizard =
    (meta.wizardName || decodeHeader(request.headers.get("x-sw-wizard")).trim()).slice(0, 80) || null;
  const guild = (meta.guild || decodeHeader(request.headers.get("x-sw-guild")).trim()).slice(0, 80);
  const sourceTime = meta.sourceTime;
  const isAdmin = user.role === "admin";

  if (!isAdmin) {
    if (!wizardId) {
      return bad(400, "無法讀取存檔的遊戲 ID（wizard_id），請重新用 SWEX 匯出 JSON 後再上傳。");
    }
    const fresh = saveFreshness(sourceTime, now);
    if (!fresh.ok) return bad(400, fresh.message ?? "JSON 檔已超過 14 天，請重新匯出後再上傳。");
    const bound = user.bound_wizard_id == null ? null : Number(user.bound_wizard_id);
    if (bound && bound !== wizardId) {
      return bad(
        403,
        `這份存檔的遊戲 ID（${wizardId}）不是你的帳號（${bound}）；會員只能上傳自己的 JSON 檔。`,
      );
    }
    // 同一個遊戲 ID 只能綁定在一個會員帳號
    const other = await env.DB.prepare(
      "SELECT id FROM users WHERE bound_wizard_id = ?1 AND id <> ?2 LIMIT 1",
    )
      .bind(wizardId, user.id)
      .first<{ id: number }>();
    if (other) {
      return bad(
        403,
        `這份存檔的遊戲 ID（${wizardId}）已綁定在其他會員帳號，會員只能上傳自己的 JSON 檔。`,
      );
    }
  }

  const guildOk = guildAllowed(guild);
  const reviewStatus = guildOk ? "ok" : "wrong_guild";
  const reviewNote = guildOk
    ? null
    : `只限公會 ${REQUIRED_GUILD}：這個存檔的公會是「${guild || "未知"}」。檔案已記錄，管理員可以查看與下載。`;

  const who = wizard ? `${safeSegment(wizard)}-` : "";
  const key = `saves/u${user.id}/${who}${stamp()}-${name}`;
  const monsters = Number(request.headers.get("x-sw-monsters") ?? 0) || null;
  const runes = Number(request.headers.get("x-sw-runes") ?? 0) || null;

  try {
    await env.SAVES.put(key, text, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: {
        userId: String(user.id),
        fileName: name,
        reviewStatus,
      },
    });

    const inserted = await env.DB.prepare(
      `INSERT INTO uploads (user_id, file_id, object_key, storage, file_name, size, wizard, wizard_id, guild, monster_count, rune_count, source_time, review_status, review_note, created_at)
       VALUES (?1, NULL, ?2, 'r2', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
       RETURNING id`,
    )
      .bind(
        user.id,
        key,
        name,
        size,
        wizard,
        wizardId,
        guild || null,
        monsters,
        runes,
        sourceTime,
        reviewStatus,
        reviewNote,
        now,
      )
      .first<{ id: number }>();

    await env.DB.prepare("UPDATE users SET consent_at = COALESCE(consent_at, ?1) WHERE id = ?2")
      .bind(now, user.id)
      .run();

    // 第一次成功上傳（公會正確）時綁定會員的遊戲 ID；之後只能上傳同一個 wizard_id 的存檔
    if (!isAdmin && guildOk && wizardId && user.bound_wizard_id == null) {
      try {
        await env.DB.prepare("UPDATE users SET bound_wizard_id = ?1 WHERE id = ?2 AND bound_wizard_id IS NULL")
          .bind(wizardId, user.id)
          .run();
      } catch (err) {
        // 同時有其他帳號綁定同一個遊戲 ID 時，唯一索引會擋下；這次上傳仍記錄，但不綁定
        console.error("bind wizard id failed", err instanceof Error ? err.message : err);
      }
    }

    // 同一個遊戲 ID 只保留最新一份有效存檔；舊的 R2 檔案一起刪掉。
    // 公會不符的存檔會保留（不取代），讓管理員仍能查看／下載。
    let replaced = 0;
    if (reviewStatus === "ok" && wizardId && inserted?.id) {
      try {
        const rows = await env.DB.prepare(
          `SELECT id, object_key, wizard, wizard_id FROM uploads
           WHERE user_id = ?1 AND deleted_at IS NULL AND id <> ?2
             AND COALESCE(review_status, 'ok') = 'ok'`,
        )
          .bind(user.id, inserted.id)
          .all<{ id: number; object_key: string | null; wizard: string | null; wizard_id: number | null }>();

        const matches = (rows.results ?? []).filter((row) =>
          row.wizard_id != null
            ? Number(row.wizard_id) === wizardId
            : Boolean(wizard) && decodeHeader(row.wizard) === wizard,
        );

        if (matches.length) {
          await Promise.allSettled(
            matches.map((row) => (row.object_key ? env.SAVES.delete(row.object_key) : Promise.resolve())),
          );
          const deletedAt = Math.floor(Date.now() / 1000);
          await env.DB.batch(
            matches.map((row) =>
              env.DB.prepare("UPDATE uploads SET deleted_at = ?1 WHERE id = ?2").bind(deletedAt, row.id),
            ),
          );
          replaced = matches.length;
        }
      } catch (err) {
        // 取代舊檔失敗不影響這次上傳；使用者仍可從清單手動刪除。
        console.error("replace old saves failed", err instanceof Error ? err.message : err);
      }
    }

    return json({
      ok: true,
      key,
      name,
      replaced,
      reviewStatus,
      warning: guildOk ? null : reviewNote,
      sourceTime,
    });
  } catch (err) {
    console.error("upload failed", err instanceof Error ? err.message : err);
    return bad(502, "存檔上傳失敗，請稍後再試");
  }
};

import type { Env } from "../../../server/env";
import { bad, json, sameOrigin } from "../../../server/http";
import { userById } from "../../../server/db";
import { hashVerifier, isVerifier, newSalt } from "../../../server/password";
import { resetTokenRow } from "../../../server/passwordReset";

/** GET /api/auth/reset-password?token=... → 檢查重設連結是否有效，回傳對應帳號 Email */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const row = await resetTokenRow(env.DB, token);
  const now = Math.floor(Date.now() / 1000);
  if (!row || row.used_at != null || row.expires_at <= now) {
    return bad(400, "重設連結已失效或已過期，請重新申請");
  }
  const user = await userById(env.DB, row.user_id);
  if (!user || user.status !== "active") {
    return bad(400, "重設連結已失效，請重新申請");
  }
  return json({ email: user.email, name: user.name, expiresAt: row.expires_at });
};

/** POST /api/auth/reset-password  { token, verifier } → 設定新密碼（連結只能使用一次） */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");

  let body: { token?: string; verifier?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad(400, "格式錯誤");
  }
  if (!isVerifier(body.verifier)) return bad(400, "新密碼格式不正確");

  const now = Math.floor(Date.now() / 1000);
  const row = await resetTokenRow(env.DB, typeof body.token === "string" ? body.token : "");
  if (!row || row.used_at != null || row.expires_at <= now) {
    return bad(400, "重設連結已失效或已過期，請重新申請");
  }
  const user = await userById(env.DB, row.user_id);
  if (!user || user.status !== "active") {
    return bad(400, "重設連結已失效，請重新申請");
  }

  const salt = newSalt();
  const hash = await hashVerifier(body.verifier, salt);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?1, password_salt = ?2, password_updated_at = ?3 WHERE id = ?4")
      .bind(hash, salt, now, user.id),
    env.DB.prepare("UPDATE password_reset_tokens SET used_at = ?1 WHERE id = ?2").bind(now, row.id),
    env.DB.prepare("DELETE FROM password_reset_tokens WHERE user_id = ?1 AND id <> ?2").bind(user.id, row.id),
    env.DB.prepare("DELETE FROM login_attempts WHERE key LIKE ?1").bind(`login:%:${user.email}`),
  ]);

  return json({ ok: true, email: user.email });
};

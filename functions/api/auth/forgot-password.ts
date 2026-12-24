import type { Env } from "../../../server/env";
import { bad, clientIp, json, sameOrigin } from "../../../server/http";
import { userByEmail } from "../../../server/db";
import { normalizeEmail } from "../../../server/password";
import { RESET_TTL, mailProvider, newResetToken, hashResetToken, sendResetEmail } from "../../../server/passwordReset";

const MAX_REQUESTS = 5;
const WINDOW_SECONDS = 15 * 60;

/** POST /api/auth/forgot-password  { email } → 寄送重設密碼連結（不回傳帳號是否存在） */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");

  let body: { email?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad(400, "格式錯誤");
  }

  const email = normalizeEmail(body.email);
  if (!email) return bad(400, "Email 格式不正確");
  if (!mailProvider(env)) {
    return bad(503, "密碼重設電郵服務尚未設定，請先聯絡管理員協助重設密碼");
  }

  const now = Math.floor(Date.now() / 1000);
  const key = `forgot:${clientIp(request)}:${email}`;
  const attempt = await env.DB.prepare("SELECT count, reset_at FROM login_attempts WHERE key = ?1")
    .bind(key)
    .first<{ count: number; reset_at: number }>();
  if (attempt && attempt.reset_at > now && attempt.count >= MAX_REQUESTS) {
    const wait = Math.ceil((attempt.reset_at - now) / 60);
    return bad(429, `請求次數過多，請 ${wait} 分鐘後再試`);
  }
  const resetAt = attempt && attempt.reset_at > now ? attempt.reset_at : now + WINDOW_SECONDS;
  const count = attempt && attempt.reset_at > now ? attempt.count + 1 : 1;
  await env.DB.prepare(
    "INSERT INTO login_attempts (key, count, reset_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at",
  )
    .bind(key, count, resetAt)
    .run();

  // 無論帳號是否存在都回傳相同結果，避免被用來探測會員電郵
  const success = { ok: true as const };
  const user = await userByEmail(env.DB, email);
  if (!user || user.status !== "active") return json(success);

  const token = newResetToken();
  const tokenHash = await hashResetToken(token);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM password_reset_tokens WHERE user_id = ?1").bind(user.id),
    env.DB.prepare(
      "INSERT INTO password_reset_tokens (user_id, token_hash, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
    ).bind(user.id, tokenHash, now, now + RESET_TTL),
  ]);

  const origin = (env.APP_ORIGIN ?? "").trim().replace(/\/+$/, "") || new URL(request.url).origin;
  const resetUrl = `${origin}/?reset=${encodeURIComponent(token)}`;
  const sent = await sendResetEmail(env, { to: user.email, name: user.name, resetUrl });
  if (!sent.ok) console.error("forgot-password email failed", sent.error);

  return json(success);
};

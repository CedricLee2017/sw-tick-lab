import type { Env } from "./env";

/** 密碼重設連結有效時間（秒） */
export const RESET_TTL = 60 * 30;

const TEXT = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 產生 32 bytes 隨機重設 token（只寄給會員，資料庫只存 hash） */
export function newResetToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
}

export async function hashResetToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", TEXT.encode(token));
  return b64url(new Uint8Array(digest));
}

export interface ResetTokenRow {
  id: number;
  user_id: number;
  expires_at: number;
  used_at: number | null;
}

export async function resetTokenRow(db: D1Database, token: string): Promise<ResetTokenRow | null> {
  if (!token || token.length > 200) return null;
  const hash = await hashResetToken(token);
  return db
    .prepare("SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?1")
    .bind(hash)
    .first<ResetTokenRow>();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type MailProvider = "brevo" | "resend";

/** 目前可用的電郵服務：優先 Brevo（可用單一驗證 Gmail 寄件人），其次 Resend */
export function mailProvider(env: Env): MailProvider | null {
  if (env.BREVO_API_KEY && (env.MAIL_FROM ?? "").trim()) return "brevo";
  if (env.RESEND_API_KEY) return "resend";
  return null;
}

/** 解析 "SW Tick Lab <you@gmail.com>" 或單純電郵地址 */
function parseFrom(raw: string): { name: string; email: string } {
  const value = raw.trim();
  const m = value.match(/^(.*?)\s*<([^<>]+)>\s*$/);
  if (m) return { name: m[1].trim() || "SW Tick Lab", email: m[2].trim() };
  return { name: "SW Tick Lab", email: value };
}

/** 寄出重設密碼電郵（Brevo 或 Resend）；未設定時回傳 false */
export async function sendResetEmail(
  env: Env,
  input: { to: string; name?: string | null; resetUrl: string },
): Promise<{ ok: boolean; error?: string }> {
  const provider = mailProvider(env);
  if (!provider) return { ok: false, error: "missing BREVO_API_KEY/MAIL_FROM or RESEND_API_KEY" };
  const who = input.name?.trim() || "你好";
  const url = input.resetUrl;
  const subject = "SW Tick Lab — 重設密碼";
  const text = [
    `${who}：`,
    "",
    "我們收到重設 SW Tick Lab 會員密碼的請求。",
    "請在 30 分鐘內打開以下連結設定新密碼：",
    url,
    "",
    "如果這不是你本人，請忽略此電郵，你的密碼不會改變。",
  ].join("\n");
  const html = `
    <div style="font-family:system-ui,-apple-system,'Segoe UI','Microsoft JhengHei',sans-serif;line-height:1.7;color:#1f2937">
      <p>${escapeHtml(who)}：</p>
      <p>我們收到重設 <b>SW Tick Lab</b> 會員密碼的請求。</p>
      <p>請在 <b>30 分鐘內</b>按下以下按鈕設定新密碼：</p>
      <p style="margin:18px 0">
        <a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#d9a441;color:#101827;text-decoration:none;font-weight:700">
          重設密碼
        </a>
      </p>
      <p style="font-size:12px;color:#6b7280">如果按鈕無法開啟，請複製以下連結到瀏覽器：<br>${escapeHtml(url)}</p>
      <p style="font-size:12px;color:#6b7280">如果這不是你本人，請忽略此電郵，你的密碼不會改變。</p>
    </div>
  `.trim();

  try {
    if (provider === "brevo") {
      const sender = parseFrom(env.MAIL_FROM ?? "");
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": env.BREVO_API_KEY ?? "",
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          sender,
          to: [{ email: input.to, name: input.name?.trim() || input.to.split("@")[0] }],
          subject,
          htmlContent: html,
          textContent: text,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        return { ok: false, error: `Brevo ${res.status}: ${detail.slice(0, 300)}` };
      }
      return { ok: true };
    }

    const from = (env.MAIL_FROM ?? "").trim() || "SW Tick Lab <onboarding@resend.dev>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to: [input.to], subject, text, html }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { ok: false, error: `Resend ${res.status}: ${detail.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

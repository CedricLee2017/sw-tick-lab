/// <reference types="@cloudflare/workers-types" />

export interface Env {
  /** D1：會員、上傳紀錄 */
  DB: D1Database;
  /** R2：存檔原文 */
  SAVES: R2Bucket;
  /** 簽發 session cookie 的密鑰（Worker secret） */
  SESSION_SECRET: string;
  /** 管理員 Email，逗號分隔 */
  ADMIN_EMAILS?: string;
  /** Brevo（Sendinblue）API key；支援以已驗證的單一 Gmail 寄件人寄信，優先於 Resend */
  BREVO_API_KEY?: string;
  /** Resend API key（備用電郵服務） */
  RESEND_API_KEY?: string;
  /** 寄件人，例如 "SW Tick Lab <your@gmail.com>"（Brevo：Sender 需先完成電郵驗證；Resend：需驗證網域） */
  MAIL_FROM?: string;
  /** 網站對外網址（用來產生重設連結）；未設定時使用請求網址 */
  APP_ORIGIN?: string;
}

export const SESSION_TTL = 60 * 60 * 24 * 30;

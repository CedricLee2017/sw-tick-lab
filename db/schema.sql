-- SW Tick Lab 會員 / 上傳紀錄（Email + 密碼）
-- 全新環境：npx wrangler d1 execute sw-tick-lab-db --remote --file=db/schema.sql
-- 舊環境升級：npx wrangler d1 execute sw-tick-lab-db --remote --file=db/migrate-002-email-password.sql

CREATE TABLE IF NOT EXISTS users (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  email               TEXT    NOT NULL UNIQUE,
  name                TEXT,
  picture             TEXT,
  role                TEXT    NOT NULL DEFAULT 'user',
  -- 舊版方案欄位（已不再使用；角色與頁面開放改由 role + settings.member_features 決定）
  tier                TEXT    NOT NULL DEFAULT 'basic',
  -- 會員綁定的遊戲 ID（wizard_id）：第一次成功上傳後綁定，只能上傳自己的 JSON
  bound_wizard_id     INTEGER,
  status              TEXT    NOT NULL DEFAULT 'active',
  -- 密碼：瀏覽器端 PBKDF2 產生的 verifier，再用隨機 salt 做 SHA-256
  password_hash       TEXT,
  password_salt       TEXT,
  password_updated_at INTEGER,
  -- 保留欄位：舊的 Google 登入帳號（之後可移除）
  google_sub          TEXT UNIQUE,
  created_at          INTEGER NOT NULL,
  last_login_at       INTEGER,
  consent_at          INTEGER
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_bound_wizard ON users(bound_wizard_id) WHERE bound_wizard_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS login_attempts (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- 會員自助重設密碼：一次性 token（資料庫只存 SHA-256 hash）
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  token_hash TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_expires ON password_reset_tokens(expires_at);

CREATE TABLE IF NOT EXISTS uploads (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  file_id       TEXT,
  object_key    TEXT,
  storage       TEXT    NOT NULL DEFAULT 'r2',
  file_name     TEXT    NOT NULL,
  size          INTEGER NOT NULL DEFAULT 0,
  sha256        TEXT,
  wizard        TEXT,
  -- 遊戲內玩家 ID（wizard_id）；同一個會員上傳同一個 ID 時取代舊備份
  wizard_id     INTEGER,
  -- 遊戲內公會名稱（guild.guild_info.name）；舊資料可從後台「補抓公會名稱」補齊
  guild         TEXT,
  monster_count INTEGER,
  rune_count    INTEGER,
  -- JSON 檔本身的匯出時間（Unix 秒；必須 14 天內）
  source_time   INTEGER,
  -- 'ok' = 正常；'wrong_guild' = 公會不是 -惡魔卡普拉-（仍會記錄給管理員查看）
  review_status TEXT    NOT NULL DEFAULT 'ok',
  review_note   TEXT,
  created_at    INTEGER NOT NULL,
  deleted_at    INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_uploads_user ON uploads(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_uploads_created ON uploads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_uploads_user_wizard ON uploads(user_id, wizard_id, created_at DESC);

-- 執行期開關（例如 force_login），改一行 SQL 就能生效，不必重新部署
CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

INSERT INTO settings (k, v) VALUES ('force_login', '0')
ON CONFLICT(k) DO NOTHING;

-- 會員功能開放清單（後台「功能開放」可修改；未設定時程式使用同一份預設值）
INSERT INTO settings (k, v)
VALUES ('member_features', '["overview","bestiary","speedtick","follow-speed","optimizer","team-opt","builds","decks","summonlog"]')
ON CONFLICT(k) DO NOTHING;

-- 上傳存檔限制：
-- users.bound_wizard_id    會員第一次成功上傳後綁定的遊戲 ID（只能上傳自己的 JSON）
-- uploads.source_time      JSON 檔本身的匯出時間（Unix 秒；14 天內才有效）
-- uploads.review_status    'ok' = 正常；'wrong_guild' = 公會不是 -惡魔卡普拉-（仍會記錄給管理員查看）
-- uploads.review_note      審核／提醒說明（例如只限公會 -惡魔卡普拉-）
ALTER TABLE users ADD COLUMN bound_wizard_id INTEGER;
ALTER TABLE uploads ADD COLUMN source_time INTEGER;
ALTER TABLE uploads ADD COLUMN review_status TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE uploads ADD COLUMN review_note TEXT;

-- 同一個遊戲 ID 只能綁定在一個會員帳號（NULL 不列入唯一限制）
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_bound_wizard ON users(bound_wizard_id) WHERE bound_wizard_id IS NOT NULL;

-- 會員功能開放設定：存在 settings 表的 member_features（JSON 陣列）
-- 後台「功能開放」分頁儲存時也會自動建立／更新這個值；這份 SQL 只是先寫入預設值。
INSERT INTO settings (k, v)
VALUES (
  'member_features',
  '["overview","bestiary","speedtick","follow-speed","optimizer","team-opt","builds","decks","summonlog"]'
)
ON CONFLICT(k) DO NOTHING;

-- 據點戰對局摘要（賽季記錄 / 目前對局）
-- 讓「還沒有戰報」的對局也能顯示三方公會、名次與獎牌
-- npx wrangler d1 execute sw-tick-lab-db --remote --file=db/migrate-008-siege-matches.sql

CREATE TABLE IF NOT EXISTS siege_matches (
  -- 同一個會員重複上傳同一場時更新分數 / 獎牌，所以用 (user_id, match_uid) 當主鍵
  match_uid     TEXT    NOT NULL,
  user_id       INTEGER NOT NULL,
  siege_id      INTEGER NOT NULL DEFAULT 0,
  match_id      INTEGER NOT NULL DEFAULT 0,
  -- 遊戲的 season_number（例如 23）
  season        INTEGER,
  start_time    INTEGER NOT NULL DEFAULT 0,
  end_time      INTEGER NOT NULL DEFAULT 0,
  -- 上傳者所屬公會（用來判斷我方名次 / 同公會共享）
  my_guild_id   INTEGER,
  my_guild_name TEXT,
  -- [{ id, name, score, pos, rating, increment }, ...]
  guilds_json   TEXT    NOT NULL,
  -- |guild_id|公會名稱|...（小寫、去零寬字元；給 guild 範圍查詢用）
  guild_keys    TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (user_id, match_uid),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_siege_matches_user_end
  ON siege_matches(user_id, end_time DESC);

CREATE INDEX IF NOT EXISTS idx_siege_matches_end
  ON siege_matches(end_time DESC);

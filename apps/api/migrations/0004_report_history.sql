-- 0004_report_history.sql — archive reports when an author edit resets the count.

CREATE TABLE report_history (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  caption_id  TEXT NOT NULL,
  reason      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  archived_at TEXT NOT NULL
);

CREATE INDEX idx_report_history_caption ON report_history (caption_id, archived_at);

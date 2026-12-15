-- 0003_reports_reset.sql — preserve report rows while resetting the count on edit.

ALTER TABLE captions ADD COLUMN reports_reset_at TEXT;

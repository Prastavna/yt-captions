-- 0001_init.sql — system of record for YT Captions.
--
-- All timestamps are ISO-8601 UTC text. `segments` is a JSON string validated
-- by packages/shared before it reaches this table.

PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id          TEXT PRIMARY KEY,             -- uuid v4
  kind        TEXT NOT NULL DEFAULT 'anon' CHECK (kind IN ('anon', 'google')),
  anon_id     TEXT UNIQUE,                  -- client-generated uuid, null after linking
  google_id   TEXT UNIQUE,                  -- Google 'sub'
  username    TEXT,
  reputation  INTEGER NOT NULL DEFAULT 0,   -- total upvotes received
  created_at  TEXT NOT NULL
);

CREATE TABLE captions (
  id            TEXT PRIMARY KEY,
  video_id      TEXT NOT NULL,
  language      TEXT NOT NULL,              -- BCP-47, e.g. 'en', 'hi', 'ja'
  user_id       TEXT NOT NULL REFERENCES users(id),
  title         TEXT,
  segments      TEXT NOT NULL,              -- JSON: [{start,end,text}, …]
  segments_hash TEXT NOT NULL,              -- sha-256 of normalized segments
  line_count    INTEGER NOT NULL,
  duration_ms   INTEGER NOT NULL,
  upvotes       INTEGER NOT NULL DEFAULT 0,
  downvotes     INTEGER NOT NULL DEFAULT 0,
  score         INTEGER NOT NULL DEFAULT 0,
  reports       INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'published', 'hidden', 'removed')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (user_id, video_id, language),          -- one caption per user/video/lang
  UNIQUE (video_id, language, segments_hash)     -- duplicate detection
);

CREATE TABLE votes (
  user_id    TEXT NOT NULL REFERENCES users(id),
  caption_id TEXT NOT NULL REFERENCES captions(id) ON DELETE CASCADE,
  value      INTEGER NOT NULL CHECK (value IN (-1, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, caption_id)
);

CREATE TABLE reports (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  caption_id TEXT NOT NULL REFERENCES captions(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, caption_id)
);

CREATE TABLE moderation_events (
  id         TEXT PRIMARY KEY,
  caption_id TEXT NOT NULL REFERENCES captions(id) ON DELETE CASCADE,
  actor      TEXT NOT NULL,                 -- 'system' or admin identity
  action     TEXT NOT NULL,                 -- approve | reject | hide | restore
  note       TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE rate_limits (
  user_id      TEXT NOT NULL,
  action       TEXT NOT NULL,
  window_start INTEGER NOT NULL,            -- epoch hour bucket
  count        INTEGER NOT NULL,
  PRIMARY KEY (user_id, action, window_start)
);

CREATE TABLE leaderboard (
  rank       INTEGER PRIMARY KEY,
  user_id    TEXT NOT NULL,
  username   TEXT,
  reputation INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

-- Worker-mediated Google OAuth (Phase 6).
CREATE TABLE oauth_states (
  state        TEXT PRIMARY KEY,
  challenge    TEXT NOT NULL,               -- S256 PKCE challenge from the extension
  verifier     TEXT NOT NULL,               -- PKCE verifier the Worker uses with Google
  redirect_uri TEXT NOT NULL,               -- extension callback URL
  anon_id      TEXT,                        -- identity to link after sign-in
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);

CREATE TABLE auth_codes (
  code_hash  TEXT PRIMARY KEY,              -- sha-256 of the one-time code
  user_id    TEXT NOT NULL REFERENCES users(id),
  challenge  TEXT NOT NULL,                 -- extension PKCE challenge to verify
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

-- Hot path: picker/overlay lookup ordered by score.
CREATE INDEX idx_caption_lookup
  ON captions (video_id, language, score DESC, created_at ASC)
  WHERE status = 'published';

CREATE INDEX idx_caption_user      ON captions (user_id, created_at DESC);
CREATE INDEX idx_caption_moderation ON captions (status, created_at ASC);
CREATE INDEX idx_votes_caption     ON votes (caption_id, value);
CREATE INDEX idx_reports_caption   ON reports (caption_id);
CREATE INDEX idx_users_google      ON users (google_id);
CREATE INDEX idx_users_reputation  ON users (reputation DESC, created_at ASC);
CREATE INDEX idx_auth_codes_expiry ON auth_codes (expires_at);
CREATE INDEX idx_oauth_states_expiry ON oauth_states (expires_at);

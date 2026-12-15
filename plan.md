# YT Captions — Implementation Plan

_Last updated: 2026-11-22 · Status: Phases 0–7 built; launch steps that need a deployed Worker, credentials, screenshots or store review remain_

A community-driven captions/lyrics extension for YouTube, for Chrome and Firefox.

Users can:

- view community-submitted captions/lyrics over a YouTube video,
- **choose** between multiple submissions for the same video + language,
- submit their own captions with a fast tap-to-sync editor,
- vote, report, and compete on a leaderboard,
- fully customize how captions look (position, size, color, background, opacity, offset).

---

## 1. Scope

### MVP (v1.0)

| In                                                    | Out                                          |
| ----------------------------------------------------- | -------------------------------------------- |
| Chrome (MV3) + Firefox (MV2) builds from one codebase | Safari, Edge store listing                   |
| YouTube watch pages (`youtube.com/watch`)             | YouTube Music, Shorts, embedded players      |
| Line-level timed captions                             | Word-level karaoke timing                    |
| In-page tap-to-sync editor over the real player       | Waveform editor, automatic speech alignment  |
| SRT + WebVTT import (no tapping needed)               | Automatic timing inference from plain lyrics |
| Shadow-DOM overlay with full styling customization    | In-video (burned-in) rendering               |
| Browse + choose + vote + report + leaderboard         | Comments, playlists, social features         |
| Anonymous-first identity, optional Google sign-in     | Email/password accounts                      |
| Worker + D1 API, moderation queue, rate limits        | Mobile app, web player                       |

### User journeys to support at launch

1. **View**: open a music video → captions appear automatically in the default language → tweak how they look → changes persist.
2. **Choose**: multiple submissions exist → pick one; the choice is remembered per video+language.
3. **Author**: paste lyrics → tap along with the song → save draft → submit → see it live.
4. **Curate**: vote, report bad captions, see leaderboard position after signing in.

---

## 2. Decisions

These were chosen deliberately; revisit only with a reason.

| #   | Decision                                                                     | Rationale                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **WXT** as the extension framework (replaces CRXJS)                          | One codebase → Chrome MV3 + Firefox MV2 manifests, Vite HMR, shadow-root UI helper, `browser` API unification. CRXJS is Chrome-only and already broken here.                                              |
| D2  | **Line-level timing** (`{ start, end, text }`)                               | Covers music videos well; keeps editor, storage, and rendering simple. Data model leaves room for words later.                                                                                            |
| D3  | **Tap-to-sync editor lives in an in-page drawer** over the real player       | Authors watch the actual video (no second tab, no iframe, works for age-restricted/members-only videos), paste-first workflow, and SRT/VTT import covers the no-tapping case. The popup stays a launcher. |
| D4  | **Shadow DOM overlay** mounted on the player container                       | Full styling freedom, no iframe postMessage plumbing, works with fullscreen/theater.                                                                                                                      |
| D5  | **Anonymous-first, Google optional**                                         | Viewing/voting works instantly; sign-in is only needed to claim credit, publish without review, and rank.                                                                                                 |
| D6  | **Cloudflare Workers + D1** backend in TypeScript                            | User directive. Replaces the old Go/Postgres/Valkey spec entirely.                                                                                                                                        |
| D7  | **D1 as system of record**, KV cache only when measured necessary            | Indexed D1 reads are sub-millisecond; don't add cache complexity before there is traffic.                                                                                                                 |
| D8  | Firefox ships **MV2**, Chrome **MV3**                                        | Firefox MV3 makes host permissions opt-in, which breaks silent content-script injection on YouTube. MV2 stays auto-granted and is still supported. WXT handles the split.                                 |
| D9  | **pnpm workspace monorepo**: `apps/extension`, `apps/api`, `packages/shared` | Caption/segment/validation types are shared by client and server; one lockfile; atomic refactors.                                                                                                         |
| D10 | Keep **Vite+ (`vp`)** for format/lint/test, **plain Vite inside WXT**        | WXT peer-depends on real `vite` ≥6.3.4; the `vite → @voidzero-dev/vite-plus-core` override must go. `vp check` / `vp test` still work.                                                                    |

---

## 3. Architecture

```
┌──────────────────────────── Chrome MV3 / Firefox MV2 ────────────────────────────┐
│                                                                                  │
│  popup (Vue + Nuxt UI)          content script (isolated)                        │
│  ├─ Submit / Browse             ├─ video-id detection (SPA aware)                │
│  ├─ Submissions                 ├─ player bridge (currentTime, events)           │
│  └─ Settings                    └─ shadow-root overlay (Vue)                     │
│            │                              │                                       │
│            └──────── background (service worker / event page) ──────┐            │
│                        API client, session, cache, messaging        │            │
└──────────────────────────────────────┬──────────────────────────────┘            │
                                       │ HTTPS (JSON, JWT / anon id)                │
                                       ▼                                             │
┌──────────────────────────── Cloudflare Worker ────────────────────────────────┐   │
│  router → middleware (auth, rate limit, validation) → handlers                │   │
│  services: captions, votes, reports, moderation, leaderboard                  │   │
└───────┬──────────────────────────┬───────────────────────────┬────────────────┘   │
        │                          │                           │
        ▼                          ▼                           ▼
   D1 (SQLite)               Rate Limiting binding        KV (later: caption cache)
   users, captions,          burst limits                 version-keyed, 10 min TTL
   votes, reports,           + D1 quota counters
   moderation, leaderboard
```

Cron Trigger: rebuild leaderboard snapshot every 10 minutes.

No server-side sessions: stateless JWT (HS256, 7 days) or a signed anonymous
credential (`X-Anon-Token`) issued by the Worker.

---

## 4. Repository layout (target)

```
yt-captions/
├─ package.json                  # workspace root; scripts delegate to apps/*
├─ pnpm-workspace.yaml
├─ plan.md
├─ AGENTS.md                     # updated: new stack, working agreements
├─ apps/
│  ├─ extension/                 # WXT
│  │  ├─ wxt.config.ts           # manifests, permissions, Nuxt UI plugin
│  │  ├─ entrypoints/
│  │  │  ├─ background.ts
│  │  │  ├─ content.ts           # bridge, overlay + editor drawer mounts
│  │  │  ├─ content/             # Overlay.vue, EditorDrawer.vue, entry
│  │  │  ├─ popup/               # index.html, main.ts, App.vue, router
│  │  │  └─ background.ts
│  │  ├─ components/             # CaptionLine, LangPicker, StyleControls, …
│  │  ├─ composables/            # useSession, useSettings, useCaptions, usePlayer
│  │  ├─ lib/                    # api client, storage, video-id, timing utils
│  │  └─ ui-config.ts            # Nuxt UI theme/config (per AGENTS.md rule)
│  └─ api/                       # Worker
│     ├─ wrangler.jsonc          # envs, D1/KV/ratelimit bindings, crons
│     ├─ migrations/0001_init.sql
│     ├─ src/index.ts
│     ├─ src/routes/*.ts
│     ├─ src/services/*.ts
│     ├─ src/db/*.ts             # prepared statements only
│     ├─ src/middleware/*.ts
│     └─ test/
└─ packages/
   └─ shared/                    # zod schemas, types, constants, score/validation
```

### Migration map for the current files

| Current                                                                | Action                                                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `manifest.config.ts`, `vite.config.ts`                                 | Delete → `apps/extension/wxt.config.ts`                                          |
| `src/ui/action-popup/*`                                                | Move to `apps/extension/entrypoints/popup/`; keep `App.vue` + `RouterView` shell |
| `src/content-script/index.ts`                                          | Rewrite as WXT content entrypoint (iframe stub is dead code)                     |
| `api/AGENTS.md`                                                        | Rewrite for Workers + D1 (old Go/Postgres/Valkey spec is obsolete)               |
| `api/Dockerfile`, `api/docker-compose.yml`, `api/go.mod`, `api/go.sum` | Delete (no Go service)                                                           |
| `dist/`, `auto-imports.d.ts`, `components.d.ts`                        | Delete (generated, and stale — references a deleted `HelloWorld.vue`)            |
| `README.md`                                                            | Rewrite as project readme                                                        |
| `.vite-hooks/`, `tsconfig*.json`, `.vscode/`                           | Adapt to workspace layout                                                        |

> ⚠️ The repo has **zero commits**. First task is committing the current state before any restructuring.

---

## 5. Data model (D1 / SQLite)

All timestamps are ISO-8601 UTC text. `segments` is a JSON string, validated at the edge.

```sql
-- 0001_init.sql
CREATE TABLE users (
  id          TEXT PRIMARY KEY,             -- uuid v4
  kind        TEXT NOT NULL DEFAULT 'anon' CHECK (kind IN ('anon','google')),
  anon_id     TEXT UNIQUE,                  -- client-generated uuid, nullable after link
  google_id   TEXT UNIQUE,                  -- Google 'sub'
  username    TEXT,
  reputation  INTEGER NOT NULL DEFAULT 0,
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
                CHECK (status IN ('pending','published','hidden','removed')),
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

-- Hot path
CREATE INDEX idx_caption_lookup
  ON captions (video_id, language, score DESC, created_at ASC)
  WHERE status = 'published';

CREATE INDEX idx_caption_user      ON captions (user_id, created_at DESC);
CREATE INDEX idx_votes_caption     ON votes (caption_id);
CREATE INDEX idx_reports_caption   ON reports (caption_id);
CREATE INDEX idx_users_google      ON users (google_id);
```

**D1 constraints to design around** (verified against current docs):

- 2 MB max row / string — cap a caption payload at **256 KB** (≈2,000 lines).
- 100 KB max SQL statement, 100 bound params (use batch, not giant `IN` lists).
- Each database is single-threaded on one primary; batch writes to cut round trips.
- 6 simultaneous connections per invocation; free plan = 50 queries/invocation.
- `batch()` is atomic (all-or-nothing) but not interactive — no read-then-decide inside a batch; use `ON CONFLICT` / `RETURNING` / `CASE`.
- Partial indexes and `RETURNING` are supported.

---

## 6. API design

Base: `https://api.<domain>/v1`. JSON only. Errors: `{ "error": "message", "code": "MACHINE_CODE" }`.
Bodies and responses use **camelCase** (`videoId`, `segments`) — the same shape as the
shared TypeScript models — while query parameters keep the documented `videoId`/`lang` names.

### Endpoints

| Method | Path                               | Auth        | Rate limit | Notes                                                                                |
| ------ | ---------------------------------- | ----------- | ---------- | ------------------------------------------------------------------------------------ |
| GET    | `/captions?videoId=&lang=&limit=5` | none        | 120/min/IP | Published captions, `score DESC`, default 5, max 20 (picker needs more than overlay) |
| GET    | `/captions/:id`                    | none        | 120/min    | Full caption incl. segments                                                          |
| POST   | `/captions`                        | anon or JWT | 5/hour     | Creates `pending` (anon) or `published` (Google)                                     |
| PUT    | `/captions/:id`                    | owner       | 10/hour    | Owner only; edits reset reports/moderation state                                     |
| DELETE | `/captions/:id`                    | owner       | 10/hour    | Soft delete → `removed`                                                              |
| POST   | `/captions/:id/vote`               | anon or JWT | 100/hour   | Upsert `-1/1`, recompute counts in same batch                                        |
| DELETE | `/captions/:id/vote`               | anon or JWT | —          | Retract vote                                                                         |
| POST   | `/captions/:id/report`             | anon or JWT | 20/hour    | Unique per user; 5 reports → auto `hidden`                                           |
| GET    | `/videos/:videoId/languages`       | none        | 120/min    | Languages with ≥1 published caption                                                  |
| GET    | `/me/submissions`                  | JWT         | —          | Own captions (all statuses)                                                          |
| GET    | `/leaderboard`                     | none        | 60/min     | Snapshot table, top 100                                                              |
| POST   | `/auth/google/start`               | none        | 20/min     | Starts Worker-mediated OAuth                                                         |
| POST   | `/auth/token`                      | none        | 20/min     | Exchanges one-time code + PKCE verifier → JWT                                        |
| GET    | `/health`                          | none        | —          | Version + D1 ping                                                                    |

Admin (behind Cloudflare Access, not public): `GET /admin/queue`, `POST /admin/moderate`.

### Caption payload

```json
{
  "videoId": "dQw4w9WgXcQ",
  "language": "en",
  "title": "Official lyrics",
  "segments": [
    { "start": 12400, "end": 15100, "text": "We're no strangers to love" },
    { "start": 15100, "end": 18900, "text": "You know the rules and so do I" }
  ]
}
```

Validation (in `packages/shared`, used by client **and** server):

- 1–2,000 lines; total payload ≤ 256 KB; video*id matches `^[A-Za-z0-9*-]{11}$`.
- `start < end`, `end - start ≥ 300 ms`, first `start ≥ 0`, duration ≤ 3 h.
- Lines must not overlap; strictly non-decreasing starts.
- No zero-length/whitespace text; per-line ≤ 500 chars.
- Language is a valid BCP-47 tag from an allowlist (start with ~25 common languages).
- Reject identical `segments_hash` for the same video+language (exact duplicate submission).
- Repetition is **not** a validation error: choruses repeat by nature. Extreme filler
  (20+ lines built from ≤ 3 distinct lines) is a moderation signal only
  (`looksLikeFiller` in `packages/shared/src/moderation.ts`).

### Identity

- **Anonymous**: the Worker issues a signed `anon` credential at `POST /v1/auth/anon` (rate-limited per IP), stored in `storage.local` and sent as `X-Anon-Token`. Quotas and burst limits are keyed by IP for anonymous callers. Client-chosen UUIDs are not accepted.
- **Google (Phase 6)**: Worker-mediated OAuth so no client secret ships and both browsers behave the same:
  1. Extension opens `/v1/auth/google/start?challenge=…&state=…` (PKCE, via `browser.identity.launchWebAuthFlow`). The redirect origin must exactly match `EXTENSION_REDIRECT_ORIGINS`.
  2. Worker redirects to Google (web client, secret held as Worker secret), handles `/callback`.
  3. Worker verifies the Google ID token (JWKS), upserts the user, mints a one-time code, redirects back to the browser-specific extension callback URL.
  4. Extension calls `POST /v1/auth/token` with code + verifier and its signed anonymous credential → HS256 JWT (7 days). The anonymous user merges into the Google account at this PKCE-bound step; merged credentials are single-use and linked accounts keep no anonymous credential.
- JWT in `storage.local` (never `sync`). Sign-out clears it.

### Caching

- Phase 4–5: no extra cache. The lookup is a covering partial index; measure p95.
- Phase 7+: KV `captions:v{n}:{video_id}:{lang}` where `n` is a global version bumped on mutations (KV is eventually consistent, ~60 s — acceptable for 10-minute TTL data). Also send `ETag` + `Cache-Control: public, max-age=60` so CDN/browser do the easy work.

### Rate limiting

- **Burst**: Workers Rate Limiting binding, per-colocated and approximate, keys `submit:{id}`, `vote:{id}`, `report:{id}`.
- **Hourly quotas**: atomic D1 upsert
  `INSERT … ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count` — one round trip, race-safe.
- Limits: 5 submits/hour, 100 votes/hour, 20 reports/hour, plus global IP limits for reads.

---

## 7. Extension architecture

### Entrypoints

| Entrypoint         | Responsibility                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background.ts`    | Single API client, session/JWT, anon id, response cache (5 min), message router (`getVideoContext`, `getCaptions`, `vote`, `submit`…)                   |
| `content.ts`       | Runs at `document_idle` on `*://*.youtube.com/*`; detects video changes (SPA), owns the player bridge, mounts/removes the overlay and the editor drawer |
| `overlay/`         | Vue UI in shadow root: caption lines, language/version picker, sync nudge, quick style toggle                                                           |
| `popup/`           | Vue + Nuxt UI, 3 routes: **Submit**, **Browse**, **Settings**                                                                                           |
| `EditorDrawer.vue` | In-page sidebar (shadow root, fixed right, resizable): paste lyrics, tap-to-sync, SRT/VTT import, draft lifecycle, keyboard shortcuts                   |

### Video detection (SPA-safe)

- Parse `v` / `list` from `location`; also handle `yt-navigate-finish`, `yt-page-data-updated`, and a `MutationObserver` fallback on `<title>`.
- Ignore `/shorts/`, `/embed/`, and non-watch pages → unmount overlay cleanly.
- Debounce re-detection; never leak listeners or shadow roots across navigations.

### Player bridge

- Resolve `#movie_player` (fallback: `video.html5-main-video`).
- Time source: `video.currentTime` via `timeupdate` + `requestAnimationFrame` while playing (line-level needs ~100 ms precision, not more).
- Events: play/pause/seeking/ended/ratechange.
- Isolated behind `lib/player.ts` — all selectors in one place; changes to YouTube's DOM only touch that file.
- Fullscreen: on `fullscreenchange`, re-parent the overlay into the fullscreen element; theater mode handled by `ResizeObserver` on the player.

### Overlay rendering & customization

CSS custom properties set from settings, so style changes are instant and cost no re-render:

- `--ytc-font-size` (16–64 px), `--ytc-font-family`, `--ytc-weight`
- `--ytc-color`, `--ytc-bg`, `--ytc-bg-opacity` (0–100%), `--ytc-radius`, `--ytc-padding`
- `--ytc-shadow`/`--ytc-stroke`, `--ytc-max-width` (40–95%), `--ytc-line-gap`
- `--ytc-bottom` / `--ytc-left` for custom drag position (clamped, container-relative)

Presets: Bottom center (default), Above controls, Top, Custom (drag). Plus global sync offset (`±3 s`, 50 ms steps) and a "hide YouTube's own captions" toggle.

### Settings model (`packages/shared` + `lib/settings.ts`)

```ts
type Settings = {
  defaultLanguage: string | null; // auto-detect from video, else this
  enabled: boolean;
  style: {
    fontSize;
    fontFamily;
    weight;
    color;
    background;
    bgOpacity;
    radius;
    padding;
    shadow;
    maxWidth;
    lineGap;
  };
  position: "bottom" | "above-controls" | "top" | "custom";
  customPosition: { x: number; y: number };
  syncOffsetMs: number;
  hideNativeCaptions: boolean;
  showPickerOnMultiple: boolean;
  preferredCaption: Record<string, string>; // `${videoId}:${lang}` → captionId
};
```

- Validated with zod; versioned (`schemaVersion`) with migrations.
- Stored in `storage.sync` (small, cross-device); drafts, JWT, anon id, caches in `storage.local`.
- Live preview in Settings uses the same `CaptionPreview` component as the overlay.

### Editor (in-page drawer)

1. Open from the popup (**Open editor**, message → content script) or `Alt+Shift+E` on a watch page. The drawer is a fixed, resizable column on the right; it never navigates away from the video.
2. Two ways in:
   - **Paste lyrics** → auto-split into lines; play and press `S` / **Stamp** for each line start, or close the last line.
   - **Import SRT / WebVTT** → cues become pre-timed lines; no tapping needed.
3. Language + optional title; drafts autosave to `storage.local` per `videoId:language` and resume on return.
4. Edit any line's start/end by hand (`mm:ss.cc`), click a line to seek, undo with `Ctrl/Cmd+Z`, discard the draft.
5. Validation is the shared schema (`packages/shared`): overlaps, minimum duration, line limits; issues are listed before submitting. Repeated lines are not an error (songs have choruses).
6. The drawer drives the **real** player (`lib/player.ts`): play/pause, seek, per-frame clock. While it is open the overlay adds the covered width to its right padding so centered captions stay visible.
7. Keyboard: `S` stamp, `Space` play/pause, `Esc` close, `Alt+Shift+E` toggle (`Alt+E` is Chrome's menu on Linux/Windows). Key events inside the drawer are isolated from YouTube's shortcuts by the shadow root.
8. Submit saves a `pending` caption to `storage.local` per video+language and the overlay renders it immediately (newest wins, the default language is preferred). This is the author's copy; the API will sync it and add community publishing + moderation. Submitting again after an edit replaces the visible one because it is newer.

### Popup pages

- **Submit**: current video header, draft hint, **Open editor** (opens the drawer), hotkey reminder.
- **Browse**: list of submissions for the current video (score, author, line count, duration), select active one, vote, report.
- **Settings**: style/position presets with live preview, sync offset, hide-native toggle, default language, sign-in state, "reset to defaults".

### Permissions (minimal, both stores)

- `storage`, `activeTab` (only needed if anything reads the tab; otherwise omit)
- Host: `*://*.youtube.com/*` (content script)
- No `tabs` permission (message content scripts instead), no `<all_urls>`, no remote code.
- Firefox-only (MV2): same host permission declared as `permissions`.

---

## 8. Phases

Estimates are rough dev-days for one experienced dev; each phase ends in a demoable state.

### Phase 0 — Baseline & migration (1–2 d) — ✅ done 2026-11-20

- [x] Commit the current state (`git add -A && git commit`) — the repo has zero commits.
- [x] Delete dead scaffolding: Go `api/*`, `dist/`, stale `auto-imports.d.ts` / `components.d.ts`, CRXJS config.
- [x] Scaffold pnpm workspace (`apps/extension`, `apps/api`, `packages/shared`).
- [x] Add WXT; remove the `vite → vite-plus-core` pnpm override; keep `vp` for `check`/`test`.
- [x] Spike: WXT + Nuxt UI v4 + Tailwind 4 in the popup **and** in a shadow-root content UI.
- [x] Rewrite `AGENTS.md` + `api/AGENTS.md` for the new stack; fix `.gitignore` (`.wxt/`, `.output/`).

**Done when:** `wxt build -b chrome` and `wxt build -b firefox` produce loadable extensions with the popup shell, and `vp check` is clean.

### Phase 1 — Extension shell & settings (3–5 d) — ✅ done 2026-11-20

- [x] Background, content, popup, overlay entrypoints wired.
- [x] Settings schema + storage + sync + migration scaffold.
- [x] Settings UI with live preview; presets; reset.
- [x] Popup router (Submit / Browse / Settings) with Nuxt UI; `ui-config.ts` theme.
- [x] Unit tests for settings validation and merging.

**Done when:** settings persist across reloads and sync across two Chrome profiles; overlay mounts on any watch page and reflects style changes live. _(Storage/overlay runtime check still pending a loaded extension — see status log.)_

### Phase 2 — Overlay & player (3–5 d) — ✅ done 2026-11-20

- [x] SPA video detection, clean unmount, no listener leaks.
- [x] Player bridge + timing loop; seeking/pause handled.
- [x] Shadow-root caption renderer (line-level) with all CSS variables.
- [x] Fullscreen re-parenting, theater mode, resize.
- [x] Drag-to-position with clamping; keyboard sync nudge.
- [x] Hide-native-captions toggle; sample caption fixture for development.

**Done when:** a bundled sample caption stays in sync through seek/fullscreen, and every style control visibly applies without layout shift. _(Verified against the built content script in a mock-player harness; a live YouTube pass still needs a paired browser.)_

### Phase 3 — Tap-to-sync editor (4–6 d) — ✅ done 2026-11-20

- [x] In-page editor drawer mounted on the watch page (opened from the popup or `Alt+Shift+E`), driving the real player.
- [x] Lyric paste, line splitting, language picker.
- [x] Tap/space stamping, undo, re-stamp, end-time editing, nudge.
- [x] SRT + WebVTT import with repair reporting (overlaps, short cues, truncation).
- [x] Full validation from `packages/shared` with inline errors.
- [x] Preview against video; resume/discard drafts.
- [x] Tests for the timing state machine, subtitle parser and import pipeline.

**Done when:** a 3-minute song can be captioned in under ~5 minutes of tapping, drafts survive reload, and invalid output is blocked with clear messages. _(Draft round-trip, import and validation verified in a built-bundle harness; the 5-minute authoring target needs a real user session with playback.)_

### Phase 4 — API + D1 (5–8 d) — ✅ built 2026-11-22

- [x] Worker app, `wrangler.jsonc` (dev/staging/prod), D1 migrations.
- [x] Repo layer with prepared statements + batch writes.
- [x] Endpoints: read, create, update, delete, vote, report, languages, health.
- [x] Anon identity middleware, quota counters, burst rate limits.
- [x] Validation + duplicate hashing + ownership checks.
- [x] `vitest-pool-workers` integration tests against local D1.
- [x] `EXPLAIN QUERY PLAN` on hot queries; plans covered by tests.
- [ ] Deploy staging + basic load test. _(needs a Cloudflare account + D1 database ids)_

**Done when:** contract tests pass in both Workers runtime and local, p95 < 150 ms at 50 rps on staging, and cross-user edits are rejected. _(Contract tests, cross-user rejection and index plans pass; staging load test pending deployment.)_

### Phase 5 — Client ↔ API + community UX (5–7 d) — ✅ built 2026-11-22

- [x] Background API client: retries, timeouts, typed errors, 5-min response cache, offline fallback.
- [x] Wire Browse: list, select preferred caption, vote, report; empty/error states.
- [x] In-player picker for multiple published captions (uses `showPickerOnMultiple`).
- [x] Wire Submit: pending state for anonymous, edit and delete own submissions.
- [x] Submissions tab.
- [ ] End-to-end journey in both browsers against staging. _(needs a deployed Worker or `wrangler dev` + a loaded extension)_

**Done when:** submit → review → published → appears for another user → vote changes ordering, all without manual DB edits. _(The client paths are implemented; the cross-user run needs a deployed API.)_

### Phase 6 — Accounts, moderation, leaderboard (5–7 d) — ✅ built 2026-11-22

- [x] Worker-mediated Google OAuth + JWT; anon→account merge.
- [x] Moderation queue + Access-protected admin routes; approve/reject/hide.
- [x] Report thresholds, auto-hide, author state in Submissions.
- [x] Leaderboard snapshot via Cron Trigger + popup entry.
- [x] Reputation updates on votes.
- [ ] Live sign-in on both browsers against a deployed Worker. _(needs Google OAuth credentials and a paired browser)_

**Done when:** sign-in works identically on Chrome and Firefox, merging preserves submissions/votes, reports hide at threshold, and leaderboard matches aggregated data. _(Merge, thresholds and snapshot are covered by Workers-runtime tests; the live OAuth round-trip is the remaining manual check.)_

### Phase 7 — Hardening & launch (4–6 d) — ◐ built 2026-11-22 (manual store steps remain)

- [x] Accessibility pass: live-region caption, dialog semantics, focus-visible rings, reduced-motion overrides, labelled controls.
- [x] UI strings extracted for i18n (English catalog + `t()`); shadow-root editor/overlay strings still inline.
- [x] Privacy-respecting diagnostics: bounded local error log shown in Settings, never uploaded.
- [x] Privacy policy, ToS, DMCA/takedown pages (Worker routes + `docs/`).
- [x] Icons (16/32/48/96/128) and store listing copy + permission justifications.
- [x] Release pipeline: CI (check/test/API/migrations/dry-run/build/ZIP), tag-driven GitHub release, `scripts/release.sh` with SHA-256.
- [ ] Store screenshots (both themes) and listing submission. _(manual: needs a paired browser and store accounts)_
- [ ] Optional hosted analytics endpoint + performance budget monitoring on staging.

**Done when:** Chrome Web Store and AMO listings are approved and the release artifact is reproducible from CI. _(CI produces the artifact; approval is external.)_

**Total: ~30–45 dev-days (~6–9 weeks full-time).**

---

## 9. Testing strategy

| Layer                    | Tool                                          | Coverage                                                                           |
| ------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| Shared validation/timing | Vitest (`vp test`)                            | schemas, hash, overlap/monotonic rules, settings migrations                        |
| API                      | `@cloudflare/vitest-pool-workers`             | every endpoint, auth, quotas, duplicate detection, report threshold, D1 migrations |
| Extension logic          | Vitest                                        | video-id parsing, player bridge state machine, draft store                         |
| E2E                      | Playwright (Chromium with unpacked extension) | view → choose → vote → report; submit journey against local Worker                 |
| Firefox                  | `web-ext run` + manual checklist              | overlay, fullscreen, storage sync, sign-in                                         |
| Visual                   | Playwright screenshots of overlay presets     | position/size/contrast regressions                                                 |

CI gate on every PR: `vp check`, `vp test`, both `wxt build` targets, Worker typecheck, D1 migration dry-run. Deploy staging on merge to `main`; production on tag.

---

## 10. Risks & mitigations

| Risk                                                                             | Impact                                            | Mitigation                                                                                                                                       |
| -------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| WXT vs Vite+ version conflict                                                    | build deadlock                                    | Remove the `vite` override globally; WXT uses real Vite. Keep `vp` only for lint/format/test. Spike in Phase 0; fallback = plain Vite scripts.   |
| Nuxt UI 4 + WXT/Tailwind 4 quirks                                                | popup or shadow UI fails to build                 | Phase 0 spike covers popup **and** content UI before anything else is built; fallback = Nuxt UI in popup only, hand-rolled CSS in overlay.       |
| YouTube DOM/player changes                                                       | overlay breaks silently                           | Single `player.ts` adapter, selector fallbacks, video-id observer, version pin in error reports.                                                 |
| WXT shadow host is 0×0 and its `all:initial!important` reset beats inline styles | overlay collapses                                 | Never style the host; size the inner `uiContainer` instead (absolute, 100%), which resolves against `#movie_player`. Verified in Firefox.        |
| Shadow-root typing triggers YouTube's single-key shortcuts                       | typing in the editor pauses/fullscreens the video | `isolateEvents: true` on the drawer's shadow root plus an editable-target guard; verified that page listeners see zero keydowns from the drawer. |
| Editor drawer covers part of the player and the caption                          | active line hidden while authoring                | Overlap measured from the drawer/player rects; centered caption positions add it to their right padding (clamped to 60% of the player).          |
| Fullscreen hides body-anchored UI                                                | editor disappears in fullscreen                   | `fullscreenchange` re-parents the drawer host into the fullscreen element and back to `body`. Implemented; needs a live fullscreen pass.         |
| Firefox MV3 host permission friction                                             | silent injection fails                            | Ship Firefox MV2 (D8).                                                                                                                           |
| D1 single-writer throughput & 2 MB rows                                          | slow writes, rejected big captions                | 256 KB cap, batch writes, indexed reads, KV cache only if p95 regresses.                                                                         |
| Anonymous identity is spoofable                                                  | spam, vote stuffing                               | Anonymous submissions go to moderation; quotas + burst limits + duplicate hash; Google users publish directly.                                   |
| Google OAuth in extensions                                                       | sign-in impossible on one browser                 | Worker-mediated PKCE flow (no client secret in extension) validated in Phase 6; sign-in is optional so it never blocks MVP.                      |
| Copyright of submitted lyrics                                                    | takedowns/legal                                   | Report + moderation workflow, DMCA page, no ads/monetization at launch, clear ToS placing responsibility on submitters.                          |
| Store review (remote code, permissions, single purpose)                          | rejection                                         | No remote scripts, YouTube-only host permission, privacy policy, minimal permission list.                                                        |
| Repo has no commits                                                              | data loss during restructure                      | Phase 0 first task; commit before touching anything.                                                                                             |

---

## 11. Open decisions (need a call before the owning phase)

1. **Worker routing**: Hono (tiny, Workers-native, good middleware/validation) vs a plain `fetch` router. Recommendation: **Hono** for the API; it is not the Go-era "no framework" constraint and stays under a few KB.
2. **Monorepo move**: ✅ resolved — `apps/extension` + `packages/shared` landed in Phase 0 (API app follows in Phase 4).
3. **Naming**: public app name, domain, Chrome/Firefox store listing name, OAuth consent screen branding.
4. **Anonymous submissions**: require moderation review (recommended) or publish immediately with post-hoc reports?
5. **YouTube Music** (`music.youtube.com`) in v1? Recommendation: **no**, but keep the player adapter capable.
6. **Leaderboard metric**: total upvotes received (recommended) vs net score vs submissions count.
7. **Admin access**: ✅ resolved — static `X-Admin-Token` (`ADMIN_TOKEN` secret) on the routes, with Cloudflare Access as an extra perimeter in production.
8. **Keep Vite+ at all?** ✅ resolved — kept for format/lint/test and git hooks; its Vite override was dropped so WXT uses real Vite.

---

## 12. First 10 tasks

1. `git add -A && git commit` the current scaffold.
2. Delete `api/*` Go files and stale generated declarations.
3. Add `pnpm-workspace.yaml`, move extension into `apps/extension`, create `packages/shared`.
4. Install WXT, remove the `vite` override, wire `wxt.config.ts` (Nuxt UI plugin, permissions, both browsers).
5. Spike: popup + shadow-root content UI render with Nuxt UI/Tailwind; record the result in this file.
6. Port the popup shell (`App.vue` + router) into `entrypoints/popup/`.
7. Build content entrypoint: video-id detection + empty shadow-root overlay.
8. Define `packages/shared` types + zod schema for captions and settings.
9. Implement settings storage + minimal Settings UI with live preview.
10. Commit Phase 0/1 and update `AGENTS.md` with the new stack and commands.

---

## 13. MVP definition of done

- [ ] Chrome and Firefox builds install and work on current YouTube watch pages.
- [ ] Captions auto-load for the preferred language and stay in sync through seek/fullscreen.
- [ ] Every style/position control works and persists (and syncs across devices).
- [ ] Users can pick between multiple submissions for a video/language.
- [ ] Tap-to-sync authoring produces a valid caption and submits it.
- [ ] Anonymous submissions enter review; approved ones appear publicly.
- [ ] Votes affect ordering; reports hide at the threshold.
- [ ] Leaderboard reflects votes; Google sign-in works on both browsers.
- [ ] API deployed on Workers + D1 with rate limits and tests; p95 < 150 ms under the target load.
- [ ] Privacy policy, ToS, and takedown process published.

---

## 14. Status log

- **2026-11-20 — Phase 0 complete.**
  - Baseline scaffold committed (`e4add2c`); Go/CRXJS/demo scaffolding deleted.
  - pnpm workspace: `apps/extension` (WXT 0.21.5) + `packages/shared`; `apps/api` reserved for Phase 4.
  - WXT builds **Chrome MV3** and **Firefox MV2** (with gecko id) from one codebase.
  - Nuxt UI 4 + Tailwind 4 verified in the popup (rendered headlessly); overlay uses plain CSS in a shadow root, as planned.
  - Shared caption schema + semantic validation + duplicate hashing in `packages/shared` (16 tests).
  - `pnpm check` (format + lint + vue-tsc + tsc) and `pnpm test` green.
  - Deferred: shadow-root overlay still needs a real YouTube runtime check (Phases 1–2); extension ID/domain are placeholders.
- **2026-11-20 — Phase 1 complete.**
  - Settings model in `packages/shared` (zod schema, defaults, presets, deep-merge parse, versioned migration scaffold).
  - Settings stored in `storage.sync`, watched live by the content script; overlay styles react to changes.
  - Settings page with live 16:9 preview, 3 presets, reset, style/position/playback controls (verified by headless render).
  - Popup shell fixed to 380×560 with a scrolling content area; current-video detection via `activeTab`.
  - 33 tests green; both browser builds green.
  - Pending: real-extension runtime checks (storage sync across profiles, overlay on a live YouTube page) — blocked on a paired browser; the debug harness confirms rendering only.
- **2026-11-20 — Phase 2 complete.**
  - Player bridge in `lib/player.ts` (selector fallbacks, rAF clock, seek helper) and binary-search line lookup in `shared/timing.ts` with offset handling.
  - Overlay renders the active line from a per-frame clock, hides in gaps, and follows the player size (percentage insets, so theater/fullscreen need no re-parenting).
  - Drag-to-position for custom layouts with size-aware clamping; `[` / `]` nudge the sync offset by 50 ms and persist it with an on-screen hint.
  - Hide-native-captions toggle injects a reversible document-level style.
  - Demo fixture via `?ytc-demo=1` until the API supplies captions.
  - Verified against the **built** content script in a mock player: 640×360 overlay, demo line at 28 px, drag persisted `{x:26,y:40}`, nudge persisted `+50 ms`, hint rendered. 41 tests green.
  - Found and fixed a real WXT trap: the shadow host is 0×0 and its `all:initial!important` reset beats inline styles, so the inner container must be sized instead (recorded in risks).
- **2026-11-20 — Phase 3 complete.**
  - First take: a full-page editor at `/editor.html?videoId=…` with an embedded YouTube player driven over the postMessage protocol (no remote script, MV3-safe).
  - Draft model in `lib/editor-model.ts`: stamping, previous-line closing, end inference, time parsing/formatting, validation via the shared schema (10 tests).
  - Drafts persist in `storage.local` per video+language, auto-save with debounce, resume on open, discard with confirmation.
  - Editor UI: lyric paste/split, language/title, per-line time editing, next-line prompt, live preview, issue list, play/pause + stamp + undo (Space / S / Ctrl+Z).
  - 54 tests green; both builds green.
- **2026-11-22 — Phase 3 revised: editor moved onto the watch page, SRT/VTT import.**
  - The separate editor tab, `editor.html` and `lib/embed-player.ts` are gone. The editor is now a resizable right-edge drawer on the watch page (`EditorDrawer.vue`, shadow root, opened from the popup or `Alt+Shift+E`).
  - It drives the **real** player (`lib/player.ts`: rAF clock, seek, play/pause), so members-only/age-restricted videos work and there is no second player to keep in sync.
  - While the drawer is open the caption overlay adds the covered width to its right padding (measured from the rects, clamped to 60%) so the active line stays visible; it re-centers when the drawer closes.
  - SRT + WebVTT parser in `packages/shared` (`subtitles.ts`) with per-cue issue reporting; import pipeline in `lib/subtitle-import.ts` repairs overlaps, drops sub-300 ms cues, truncates long cues and reports every adjustment. 22 new tests.
  - Shadow-root key isolation (`isolateEvents: true`): typing in the drawer cannot trigger YouTube shortcuts. Harness check: 0 page-level keydowns from two synthetic keys typed in the drawer, while page-level `S` still stamps.
  - Popup **Open editor** now messages the active tab and shows a reload hint if the content script is not there.
  - Fixed a validation false positive: the old ">40% duplicate lines" rule blocked ordinary songs (a 6-line chorus sung 4 times is 60% repeats). Repetition is no longer a validation error; `looksLikeFiller` (20+ lines from ≤3 distinct lines) is a conservative moderation signal instead, and the drawer only shows a non-blocking note.
  - **Submit now does something.** It saves a `pending` submission (id, language, title, segments, createdAt) to `storage.local` and the overlay switches to it immediately — verified by importing/authoring, clicking Submit, and seeing the demo line replaced by "First submitted line" plus a "Submitted · pending" badge. Newest submission wins; the default language is preferred.
  - Community publishing is still Phase 4/5: the button tooltip and toast say the caption is on this device only.
  - Verified in the built-bundle harness: 420×760 drawer, saved draft with 5 lines, `S` stamp persisted, SRT import produced 3 ready lines ("Imported 3 of 3 cues from SRT"), Esc closed the drawer and re-centered the caption, overlay padding-right `calc(4% + 240px)` at a 240 px overlap. 83 tests green; both builds green.
- **2026-11-22 — Phase 4 complete (API + D1).**
  - `apps/api` is a Hono Worker with D1, prepared statements only, typed service/db/middleware layers.
  - Migrations create `users`, `captions`, `votes`, `reports`, `moderation_events`, `rate_limits`, `leaderboard`, and the OAuth tables; hot caption lookup is a partial index on `(video_id, language, score DESC, created_at)` for `published`.
  - Endpoints: `/v1/health`, captions CRUD, vote/retract, report, `/v1/videos/:id/languages`, `/v1/me`, `/v1/me/submissions`, `/v1/leaderboard`, Worker-mediated Google OAuth start/callback/token/session, and token-protected `/v1/admin/queue|moderate|leaderboard/rebuild`.
  - Identity: `X-Anon-Id` (uuid) or HS256 JWT; anonymous submissions are `pending`, Google users publish directly unless `looksLikeFiller` flags them.
  - Abuse controls: atomic hourly D1 quotas (5 submit / 100 vote / 20 report / 10 edit), optional Workers Rate Limiting burst bindings, duplicate `segments_hash`, one caption per user+video+language, five reports auto-hide.
  - 26 Workers-runtime tests (`vitest-pool-workers` + local D1) cover health, CRUD, ownership, validation, duplicates, quotas, votes, reports, moderation, leaderboard and auth. Local `wrangler dev` smoke test created a pending caption.
  - `EXPLAIN QUERY PLAN` is part of the test suite: the caption lookup uses `idx_caption_lookup`, user submissions use `idx_caption_user`, vote counts use `idx_votes_caption`. (29 tests after Phases 5–7.)
  - Deploy still needs real D1 database ids + secrets (`JWT_SECRET`, `ADMIN_TOKEN`, optional Google client id/secret); see the Phase 4/6 notes in `apps/api/AGENTS.md`.
- **2026-11-22 — Phase 5 complete (client ↔ API + community UX).**
  - Background worker is the single API client: anon id / JWT headers, 8 s timeouts, retrying GETs, typed failures, a persisted 5-minute response cache, stale fallback, and cache invalidation on mutations.
  - Submit now posts to `/v1/captions`; `CAPTION_EXISTS` becomes an update of the author's existing caption. Published Google submissions say so, anonymous ones show the pending/review state. Transient failures queue a `synced: false` local copy that the background sync retries on startup or via **Sync now**.
  - The overlay resolves: explicit per-video+language preference → the author's own pending/queued caption → the top published caption → any local copy. It re-resolves on navigation, settings changes, submission changes and sign-in.
  - Browse lists published captions with language, line count, duration, author, score, vote state and status; supports up/down voting (click again to retract), report with a reason, use/clear a preferred caption, and edit/delete for the owner.
  - The overlay itself shows a **CC** picker when `showPickerOnMultiple` is on and two or more published captions exist; choosing one stores the same per-video+language preference without opening the popup.
  - New **Mine** tab lists all of the user's submissions with review state, opens one in the editor (saving it as the draft), deletes remote or device-only rows, and syncs queued submissions.
  - Google sign-in via Worker-mediated PKCE + `browser.identity.launchWebAuthFlow`; optional per plan, anonymous browsing/authoring still works. Added the `identity` permission.
  - `WXT_API_BASE_URL` overrides the placeholder Worker URL (see `apps/extension/.env.example`).
  - 92 workspace tests + 26 Workers-runtime API tests green; Chrome MV3 and Firefox MV2 builds green. End-to-end against staging remains a deployment task.
- **2026-11-22 — Phase 6 complete (accounts, moderation, leaderboard).**
  - Google sign-in is Worker-mediated with PKCE, RS256 ID-token verification against Google's JWKS, one-time code exchange and a 7-day HS256 JWT stored in `storage.local`.
  - Anonymous content merges into the Google account; colliding votes/reports are resolved in favour of the existing account, then the anon identity is adopted so the extension keeps its history.
  - Moderation queue (`pending`/`hidden`/`published`), approve/reject/hide/restore transitions and a `moderation_events` audit trail; admin routes require `X-Admin-Token` and should sit behind Cloudflare Access too.
  - Five reports auto-hide a caption; hiding and deletion recompute author reputation. Reputation is total upvotes on published captions.
  - Leaderboard table is rebuilt by the 10-minute Cron Trigger (and on demand through the admin route); the popup shows the top five with the last snapshot.
  - Author review state is visible in the Mine tab; sign-in state and sign-out live in the popup header card.
  - 27 Workers-runtime tests now include the identity merge; 92 workspace tests and both builds green. Live OAuth needs credentials + a browser.
- **2026-11-22 — Phase 7 hardening (launch steps remaining).**
  - Accessibility: the caption is an `aria-live` status region, the drawer is a labelled dialog, controls have visible focus rings, and `prefers-reduced-motion` disables overlay/drawer transitions.
  - i18n foundation: `lib/i18n.ts` with an English catalog and `t()` for popup navigation, auth, page headers and empty states. Shadow-root editor/overlay strings remain inline for the first translation pass.
  - Local-only diagnostics: bounded 25-entry error log (`lib/error-log.ts`), surfaced in Settings with a clear action; it is never uploaded.
  - Legal pages served by the Worker at `/privacy`, `/terms`, `/dmca` and mirrored in `docs/`; links appear in Settings.
  - Store assets: generated 16/32/48/96/128 icons, listing copy and permission justifications in `store/listing.md`.
  - Release pipeline: GitHub Actions CI (format/lint/typecheck, both test suites, local D1 migrations, Worker dry-run, both builds, store ZIPs) and a tag-driven release workflow; `scripts/release.sh` writes ZIPs plus `SHA256SUMS`.
  - Still manual: real store screenshots/submission, a hosted analytics/error endpoint if wanted, and staging performance measurement.
- **2026-12-15 — Security audit fixes.**
  - Anonymous identity is now a server-signed credential (`POST /v1/auth/anon`, `X-Anon-Token`); client UUIDs are rejected and per-IP quotas/burst limits apply to anonymous callers.
  - OAuth state no longer carries a client `anonId`; linking uses the signed anonymous principal at token exchange, redirect origins must match `EXTENSION_REDIRECT_ORIGINS`, the merge is single-use, linked Google rows keep no anonymous credential, and colliding votes trigger counter/reputation recompute.
  - Moderation races are closed with conditional status/`updated_at` updates and atomic admin transitions; hidden captions cannot be edited back; report history is preserved while counts reset; reputation recomputes on edits and auto-hide; DELETE vote and auth routes are rate-limited; PKCE verifier is checked atomically before consuming a code; request bodies and API responses are size/timeout bounded; admin token comparison is constant-time.
  - Extension: closed shadow roots and trusted-event checks for overlay/editor; stale API fallback only for network/timeout/retryable failures; demo fixture gated to dev; popup submission lists clear and ignore stale responses; subtitle parsing is linear and size-limited.
  - CI/release: actions pinned to commit SHAs, least-privilege permissions, release provenance attestations, Dependabot for actions.

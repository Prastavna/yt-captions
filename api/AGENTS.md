# AGENTS.md

## Project: YouTube Community Captions API (Custom Infra)
A YouTube captions Chrome extension that will show the community accumulated captions. This extension would primarily target music videos. Users can submit one caption per video per language. There would be a leaderboard. upvote/downtime and a report feature, just like the SponsorBlock extension for YouTube.

This document defines how an AI agent must build the backend API under **strict constraints**:

* No frameworks
* Custom Google OAuth
* PostgreSQL (self-managed)
* Valkey (Redis-compatible)
* Docker + Coolify deployment

---

# 1. Objective

Build a **minimal, high-performance Go backend** that:

* Serves top 5 captions per video/language
* Handles voting, reporting, leaderboard
* Prevents spam
* Scales read-heavy traffic efficiently

---

# 2. Tech Stack (Strict)

* Language: **Go (net/http only, no frameworks) >= 1.25**
* Database: **PostgreSQL**
* Cache: **Valkey**
* Auth: **Custom Google OAuth (no Supabase)**
* Hosting: **Docker → Coolify**
* Reverse Proxy: **Caddy or Nginx**

---

# 3. System Architecture

```
Chrome Extension
        ↓
   CDN (optional later)
        ↓
   Go API (stateless)
        ↓
  Valkey (cache + rate limit)
        ↓
  PostgreSQL
```

---

# 4. Project Structure (Strict)

```
/cmd/server/main.go

/internal
  /auth        → Google OAuth, JWT
  /api         → HTTP handlers
  /db          → DB connection + queries
  /models      → structs
  /services    → business logic
  /cache       → Valkey client
  /middleware  → auth, rate limit

/pkg
  /utils       → helpers
  /logger

/migrations
```

---

# 5. Authentication (Google OAuth - Custom)

## Flow

1. Client sends Google ID token
2. Backend verifies using Google certs:

   * https://www.googleapis.com/oauth2/v3/certs
3. Extract:

   * `sub` → google_id
   * email (optional)
4. Upsert user in DB
5. Issue **JWT (signed by server)**

---

## JWT Rules

* Signed using HMAC (HS256)
* Expiry: 7 days
* Stored client-side

---

## Middleware

* Validate JWT
* Attach `user_id` to request context

---

# 6. Database Schema

## users

```sql
CREATE TABLE users (
  id UUID PRIMARY KEY,
  google_id TEXT UNIQUE NOT NULL,
  username TEXT,
  reputation INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);
```

---

## videos

```sql
CREATE TABLE videos (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMP DEFAULT NOW()
);
```

---

## captions

```sql
CREATE TABLE captions (
  id UUID PRIMARY KEY,
  video_id TEXT REFERENCES videos(id),
  user_id UUID REFERENCES users(id),
  language VARCHAR(10),

  segments JSONB NOT NULL,

  upvotes INT DEFAULT 0,
  downvotes INT DEFAULT 0,
  score FLOAT DEFAULT 0,

  reports INT DEFAULT 0,
  is_hidden BOOLEAN DEFAULT FALSE,

  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  UNIQUE(user_id, video_id, language)
);
```

---

## votes

```sql
CREATE TABLE votes (
  user_id UUID,
  caption_id UUID,
  value SMALLINT CHECK (value IN (-1, 1)),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  PRIMARY KEY (user_id, caption_id)
);
```

---

## reports

```sql
CREATE TABLE reports (
  id UUID PRIMARY KEY,
  user_id UUID,
  caption_id UUID,
  reason TEXT,
  created_at TIMESTAMP DEFAULT NOW(),

  UNIQUE(user_id, caption_id)
);
```

---

# 7. Required Indexes

```sql
CREATE INDEX idx_caption_lookup
ON captions(video_id, language, score DESC)
WHERE is_hidden = false;

CREATE INDEX idx_votes_caption
ON votes(caption_id);

CREATE INDEX idx_reports_caption
ON reports(caption_id);
```

---

# 8. Core API Endpoints

## GET /captions

Query:

* video_id
* lang

Behavior:

* Check Valkey cache
* If miss → query DB
* Return top 5 captions

---

## POST /captions

* Validate payload ≤ 2MB
* Enforce uniqueness
* Insert caption
* Invalidate cache

---

## PUT /captions/:id

* Only owner can edit
* Update segments
* Invalidate cache

---

## POST /vote

* Upsert vote
* Update counts
* Recalculate score
* Invalidate cache

---

## POST /report

* Insert report
* Increment counter
* If reports ≥ 5 → hide caption
* Invalidate cache

---

## GET /leaderboard

* Aggregate total upvotes per user

---

# 9. Caching (Valkey)

## Keys

```
captions:{video_id}:{lang}
rate:{user_id}:{action}
```

---

## TTL

* Captions: 10 minutes
* Rate limit: sliding window

---

## Cache Strategy

* Always read from cache first
* Cache only:

  * Top 5 captions
* Invalidate on:

  * caption create/update
  * vote
  * report/hide

---

# 10. Rate Limiting (Valkey)

## Limits

```
submit_caption → 5/hour
vote → 100/hour
report → 20/hour
```

## Strategy

* Token bucket or sliding window
* Key:

```
rate:{user_id}:{action}
```

---

# 11. Anti-Spam Rules

## Hard Rules

* 1 caption per user/video/lang
* Max payload 2MB

## Duplicate Detection

* Compute hash of segments JSON
* Reject if identical caption exists

## Content Validation

Reject:

* Empty segments
* Repeated text spam

---

# 12. Ranking Logic

## MVP

```
score = upvotes - downvotes
```

Recalculate on every vote update.

---

# 13. Query (Critical Path)

```sql
SELECT *
FROM captions
WHERE video_id = $1
  AND language = $2
  AND is_hidden = false
ORDER BY score DESC
LIMIT 5;
```

---

# 14. Performance Rules

* Use connection pooling (pgx recommended)
* No ORM allowed
* Use prepared statements
* Avoid joins in hot paths
* P95 < 150ms

---

# 15. Error Format

```json
{
  "error": "message"
}
```

---

# 16. Logging

* JSON structured logs
* Log:

  * errors
  * auth failures
  * rate limit hits

---

# 17. Docker Setup

## Requirements

* Multi-stage build
* Small final image (alpine or distroless)

---

## Example

```dockerfile
FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY . .
RUN go build -o app ./cmd/server

FROM alpine:latest
WORKDIR /app
COPY --from=builder /app/app .
CMD ["./app"]
```

---

# 18. Environment Variables

```
DB_URL=
VALKEY_URL=
JWT_SECRET=
GOOGLE_CLIENT_ID=
PORT=
```

---

# 19. Deployment (Coolify)

* Deploy API container
* Deploy Postgres
* Deploy Valkey
* Configure internal networking
* Enable auto-restart

---

# 20. Development Rules (Strict)

* No frameworks (no Gin, Fiber, Echo)
* No ORM
* No microservices
* Keep code explicit and simple
* Every feature must consider cache invalidation
* Always enforce DB constraints

---

# 21. Definition of Done

Backend is complete when:

* All endpoints functional
* Google auth working
* JWT auth working
* Cache working
* Rate limiting active
* Duplicate captions prevented
* Top 5 captions served correctly under load

---

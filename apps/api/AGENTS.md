# API — Cloudflare Worker + D1

This app is the backend for the YT Captions extension. It supersedes the old
Go/Postgres/Valkey design that used to live in this folder.

Read `../../plan.md` (§5 data model, §6 API design, §10 risks) before changing
anything here.

## Constraints

- TypeScript on Cloudflare Workers; no Node-only APIs.
- D1 (SQLite) is the system of record. No ORM. Prepared statements only.
- Every hot-path query must use an index; verify with `EXPLAIN QUERY PLAN`.
- `batch()` is atomic but not interactive: no read-then-decide inside a batch.
  Use `ON CONFLICT`, `RETURNING` or `CASE`.
- Caption payloads: max 256 KB, max 2,000 lines, max 3 hours.
- Validate every request with the schemas in `packages/shared`; the extension
  uses the same schemas, so keep them as the single source of truth.
- Errors are JSON: `{ "error": "message", "code": "MACHINE_CODE" }`.
- No secrets in code. `JWT_SECRET`, `GOOGLE_CLIENT_SECRET`, `ADMIN_TOKEN` etc.
  are Worker secrets (`wrangler secret put`).
- Anonymous users can read and vote; anonymous submissions are created as
  `pending` and require moderation. Google users publish directly.

## Endpoints

See `plan.md` §6. Route handlers live in `src/routes`, business logic in
`src/services`, and all SQL in `src/db` (never inline SQL in handlers).

## Commands

```sh
pnpm -F @yt-captions/api dev          # wrangler dev (local D1)
pnpm -F @yt-captions/api test         # vitest-pool-workers
pnpm -F @yt-captions/api deploy       # production
wrangler d1 migrations apply yt-captions --local
wrangler d1 migrations apply yt-captions --remote
```

## Testing

API tests run inside the Workers runtime with `@cloudflare/vitest-pool-workers`
and a local D1 database. Every endpoint gets a happy-path and an auth-failure
test, plus one quota/duplicate test per mutation.

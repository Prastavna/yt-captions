# YT Captions

Community-submitted captions and lyrics for YouTube, for Chrome and Firefox.

View captions over a video, pick between community submissions, submit your own
with a fast in-page tap-to-sync editor (or import SRT/VTT), vote, report, and
customize every aspect of how captions look.

See [plan.md](./plan.md) for the architecture, phases and roadmap.

## Stack

- **Extension**: [WXT](https://wxt.dev) + Vue 3 + Nuxt UI 4 + Tailwind CSS 4
  (Chrome MV3 and Firefox MV2 from one codebase)
- **API**: Cloudflare Workers + D1, Hono routing, prepared statements only
- **Shared**: `packages/shared` — caption schemas, validation, subtitle parsing
  and API contract types used by both the extension and the API
- **Tooling**: pnpm workspaces, Vite+ (`vp`) for format/lint/test

## Layout

```
apps/extension   WXT extension (popup, content script, overlay, editor drawer)
apps/api         Cloudflare Worker + D1 + migrations + Workers-runtime tests
packages/shared  Shared types, zod schemas, validation, SRT/VTT parser
docs             Privacy, terms and copyright/takedown policies
store            Store listing copy and permission justifications
scripts          Release packaging
```

## Development

```sh
pnpm install
pnpm dev            # Chrome (load apps/extension/.output/chrome-mv3)
pnpm dev:firefox    # Firefox
pnpm build          # production builds for both browsers
pnpm check          # format, lint, type checks
pnpm test           # shared + extension unit tests
pnpm test:api       # API integration tests in the Workers runtime (local D1)

pnpm -F @yt-captions/api dev          # Worker on http://localhost:8787
pnpm -F @yt-captions/api db:migrate:local
```

Point the extension at the local Worker by copying
`apps/extension/.env.example` to `apps/extension/.env` and keeping
`WXT_API_BASE_URL=http://localhost:8787`. Without it the build targets the
placeholder `https://yt-captions-api.workers.dev`.

Extension development requires Node >= 22. Load the unpacked extension from
`.output/chrome-mv3` (Chrome) or `.output/firefox-mv2` (Firefox) if the dev
runner does not open a browser automatically.

## Deploying the API

`apps/api/AGENTS.md` has the full checklist. In short: create D1 databases, put
their ids in `apps/api/wrangler.jsonc`, set `JWT_SECRET` and `ADMIN_TOKEN`
secrets, optionally configure Google OAuth, apply migrations, then
`wrangler deploy --env staging`.

## Testing

- `vp test` — shared validation/timing/settings and extension logic.
- `pnpm test:api` — every endpoint, ownership, quotas, duplicates, votes,
  reports, moderation, leaderboard and auth inside the Workers runtime.
- CI (`.github/workflows/ci.yml`) also applies migrations and runs a Worker
  bundle dry-run on every push.
- `scripts/release.sh` builds store ZIPs and `SHA256SUMS`.

## Release

Bump the version, then run `./scripts/release.sh`. Artifacts land in `release/`.
Tagging `v*` produces a GitHub release with the ZIPs, checksums and build
provenance attestations. Verify a downloaded archive with
`gh attestation verify <archive> --repo <owner>/<repo>`.

Store copy lives in [store/listing.md](./store/listing.md); policies live in
[docs/](./docs). Replace the placeholder contact before publishing.

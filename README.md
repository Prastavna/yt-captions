# YT Captions

Community-submitted captions and lyrics for YouTube, for Chrome and Firefox.

View captions over a video, pick between community submissions, submit your own
with a fast in-page tap-to-sync editor (or import SRT/VTT), vote, report, and
customize every aspect of how captions look.

See [plan.md](./plan.md) for the architecture, phases and roadmap.

## Stack

- **Extension**: [WXT](https://wxt.dev) + Vue 3 + Nuxt UI 4 + Tailwind CSS 4
  (Chrome MV3 and Firefox MV2 from one codebase)
- **API**: Cloudflare Workers + D1 (TypeScript)
- **Shared**: `packages/shared` — caption schemas, validation, subtitle parsing
  and types used by both the extension and the API
- **Tooling**: pnpm workspaces, Vite+ (`vp`) for format/lint/test

## Layout

```
apps/extension   WXT extension (popup, content script, overlay, editor drawer)
apps/api         Cloudflare Worker + D1 (Phase 4)
packages/shared  Shared types, zod schemas, validation, SRT/VTT parser
```

## Development

```sh
pnpm install
pnpm dev            # Chrome (load apps/extension/.output/chrome-mv3)
pnpm dev:firefox    # Firefox
pnpm build          # production builds for both browsers
pnpm check          # format, lint, type checks
pnpm test           # unit tests
```

Extension development requires Node >= 22. Load the unpacked extension from
`.output/chrome-mv3` (Chrome) or `.output/firefox-mv2` (Firefox) if the dev
runner does not open a browser automatically.

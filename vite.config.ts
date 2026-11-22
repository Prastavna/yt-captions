import { defineConfig } from "vite-plus";

// Vite+ drives formatting, linting and tests for the whole workspace.
// The extension build itself is owned by WXT (see apps/extension/wxt.config.ts),
// the API build by Wrangler (see apps/api/wrangler.jsonc).
export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  lint: {
    options: {
      // Type-aware lint rules only. Full type checking (including .vue SFCs)
      // is done by vue-tsc via `pnpm typecheck`, which understands Volar.
      typeAware: true,
      typeCheck: false,
    },
  },
  test: {
    // API tests run inside the Workers runtime via `pnpm test:api`; they use
    // `cloudflare:test` and cannot run in the Node test environment.
    include: ["packages/**/*.test.ts", "apps/extension/**/*.test.ts"],
  },
});

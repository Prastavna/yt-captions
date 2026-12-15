import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(new URL("./migrations", import.meta.url).pathname);

  return {
    plugins: [
      cloudflareTest({
        main: "./src/index.ts",
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            JWT_SECRET: "test-secret-that-is-long-enough",
            ADMIN_TOKEN: "test-admin-token",
            GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
            EXTENSION_REDIRECT_ORIGINS: "https://abcdef.chromiumapp.org",
            ENVIRONMENT: "development",
            PUBLIC_APP_NAME: "YT Captions",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
    },
  };
});

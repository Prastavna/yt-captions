import { applyD1Migrations, env } from "cloudflare:test";

// Applies every migration once per test worker; `d1_migrations` makes it
// idempotent across test files.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

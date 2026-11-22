import type { D1Migration } from "@cloudflare/vitest-pool-workers";
import type { Env as ApiEnv } from "../src/types";

declare global {
  namespace Cloudflare {
    interface Env extends ApiEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}

declare module "cloudflare:test" {
  interface ProvidedEnv extends ApiEnv {
    TEST_MIGRATIONS: D1Migration[];
  }
}

export {};

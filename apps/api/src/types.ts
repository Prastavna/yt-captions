import type { UserKind } from "@yt-captions/shared";

/** Bindings available to the Worker (see wrangler.jsonc). */
export interface Env {
  DB: D1Database;

  ENVIRONMENT?: string;
  PUBLIC_APP_NAME?: string;

  /** HS256 signing key for extension JWTs. Set with `wrangler secret put`. */
  JWT_SECRET?: string;
  JWT_TTL_SECONDS?: string;

  /** Worker-mediated Google OAuth (optional; sign-in is disabled without it). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  /** Comma-separated exact extension callback origins allowed for OAuth redirects. */
  EXTENSION_REDIRECT_ORIGINS?: string;

  /** Static admin token for the Access-protected moderation routes. */
  ADMIN_TOKEN?: string;
  /** Lifetime of a signed anonymous credential in seconds. */
  ANON_TTL_SECONDS?: string;

  /** Cloudflare Rate Limiting bindings; optional so local dev works without them. */
  SUBMIT_LIMITER?: RateLimit;
  VOTE_LIMITER?: RateLimit;
  REPORT_LIMITER?: RateLimit;
  READ_LIMITER?: RateLimit;
  AUTH_LIMITER?: RateLimit;
  ANON_LIMITER?: RateLimit;
}

export interface AuthUser {
  id: string;
  kind: UserKind;
  username: string | null;
  reputation: number;
  createdAt: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user?: AuthUser;
  };
};

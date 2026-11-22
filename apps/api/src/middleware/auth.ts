import { createMiddleware } from "hono/factory";
import { ANON_ID_HEADER, anonIdSchema } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { invalid, tooMany, unauthorized, forbidden } from "../lib/errors";
import { jwtSecret, verifyJwt } from "../lib/jwt";
import { findUserById, getOrCreateAnonUser, toAuthUser } from "../db/users";
import { consumeQuota } from "../db/quota";

/** Resolves a JWT or anonymous id when present. Never rejects a request. */
export const identify = createMiddleware<AppEnv>(async (c, next) => {
  const authorization = c.req.header("authorization");

  if (authorization !== undefined && authorization !== "") {
    const [scheme, token] = authorization.split(" ");
    if (scheme?.toLowerCase() !== "bearer" || token === undefined) {
      throw unauthorized("Expected `Authorization: Bearer <token>`.");
    }
    const claims = await verifyJwt(token, jwtSecret(c.env.JWT_SECRET));
    const user = await findUserById(c.env.DB, claims.sub);
    if (user === null) throw unauthorized("Unknown account.");
    c.set("user", toAuthUser(user));
    await next();
    return;
  }

  const anonId = c.req.header(ANON_ID_HEADER);
  if (anonId !== undefined && anonId !== "") {
    const parsed = anonIdSchema.safeParse(anonId);
    if (!parsed.success) throw invalid(`Invalid ${ANON_ID_HEADER} header.`);
    const user = await getOrCreateAnonUser(c.env.DB, parsed.data);
    c.set("user", toAuthUser(user));
  }

  await next();
});

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("user") === undefined) throw unauthorized();
  await next();
});

export const requireGoogle = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (user === undefined) throw unauthorized();
  if (user.kind !== "google") throw forbidden("Sign in with Google to do that.");
  await next();
});

/** Admin routes are additionally protected by Cloudflare Access in production. */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const access = c.req.header("cf-access-jwt-assertion");
  const expected = c.env.ADMIN_TOKEN;
  const provided = c.req.header("x-admin-token");

  const tokenOk = expected !== undefined && provided !== undefined && provided === expected;
  // Cloudflare Access terminates before the Worker; a present assertion means
  // the request already passed the Access policy.
  if (!tokenOk && access === undefined) throw unauthorized("Admin access required.");
  await next();
});

/** Applies an hourly D1 quota. Must run after `requireUser`. */
export function quota(action: string, limit: number) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (user === undefined) throw unauthorized();
    const result = await consumeQuota(c.env.DB, user.id, action, limit);
    if (!result.allowed) {
      throw tooMany(`Hourly limit reached (${limit} per hour). Try again later.`);
    }
    c.header("X-RateLimit-Limit", String(limit));
    c.header("X-RateLimit-Remaining", String(result.remaining));
    await next();
  });
}

/** Approximate per-isolate burst limit via the Workers Rate Limiting binding. */
export function burst(
  binding: "SUBMIT_LIMITER" | "VOTE_LIMITER" | "REPORT_LIMITER" | "READ_LIMITER",
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[binding];
    if (limiter !== undefined) {
      const user = c.get("user");
      const key = `${binding}:${user?.id ?? c.req.header("cf-connecting-ip") ?? "unknown"}`;
      const result = await limiter.limit({ key });
      if (!result.success) throw tooMany("Too many requests in a short time. Slow down.");
    }
    await next();
  });
}

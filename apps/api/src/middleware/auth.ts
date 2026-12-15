import { createMiddleware } from "hono/factory";
import type { Context } from "hono";
import { ANON_TOKEN_HEADER } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { tooMany, unauthorized, forbidden } from "../lib/errors";
import { timingSafeEqual } from "../lib/crypto";
import { jwtSecret, verifyJwt } from "../lib/jwt";
import { findUserById, toAuthUser } from "../db/users";
import { consumeQuota } from "../db/quota";

function clientIp(c: Context<AppEnv>): string {
  return c.req.header("cf-connecting-ip") ?? "unknown";
}

/** Resolves a Google JWT or a signed anonymous credential. Never sets a user on bad input. */
export const identify = createMiddleware<AppEnv>(async (c, next) => {
  const authorization = c.req.header("authorization");

  if (authorization !== undefined && authorization !== "") {
    const [scheme, token] = authorization.split(" ");
    if (scheme?.toLowerCase() !== "bearer" || token === undefined) {
      throw unauthorized("Expected `Authorization: Bearer <token>`.");
    }
    const claims = await verifyJwt(token, jwtSecret(c.env.JWT_SECRET));
    const user = await findUserById(c.env.DB, claims.sub);
    if (user === null || claims.kind !== user.kind) throw unauthorized("Unknown account.");
    c.set("user", toAuthUser(user));
    await next();
    return;
  }

  const anonToken = c.req.header(ANON_TOKEN_HEADER);
  if (anonToken !== undefined && anonToken !== "") {
    const claims = await verifyJwt(anonToken, jwtSecret(c.env.JWT_SECRET));
    if (claims.kind !== "anon") throw unauthorized("Invalid anonymous credential.");
    const user = await findUserById(c.env.DB, claims.sub);
    if (user === null || user.kind !== "anon") throw unauthorized("Unknown anonymous user.");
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

/** Admin routes require the static token; put them behind Cloudflare Access too. */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const expected = c.env.ADMIN_TOKEN;
  const provided = c.req.header("x-admin-token");

  if (expected === undefined || provided === undefined) {
    throw unauthorized("Admin access required.");
  }
  if (!(await timingSafeEqual(provided, expected))) {
    throw unauthorized("Admin access required.");
  }
  await next();
});

/** Applies an hourly D1 quota. Must run after `requireUser`. */
export function quota(action: string, limit: number) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (user === undefined) throw unauthorized();
    const key = user.kind === "google" ? user.id : `ip:${clientIp(c)}`;
    const result = await consumeQuota(c.env.DB, key, action, limit);
    if (!result.allowed) {
      throw tooMany(`Hourly limit reached (${limit} per hour). Try again later.`);
    }
    c.header("X-RateLimit-Limit", String(limit));
    c.header("X-RateLimit-Remaining", String(result.remaining));
    await next();
  });
}

/** Applies an hourly D1 quota keyed by the caller's IP (for unauthenticated routes). */
export function quotaByIp(action: string, limit: number) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const result = await consumeQuota(c.env.DB, `ip:${clientIp(c)}`, action, limit);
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
  binding: "SUBMIT_LIMITER" | "VOTE_LIMITER" | "REPORT_LIMITER" | "READ_LIMITER" | "AUTH_LIMITER",
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[binding];
    if (limiter !== undefined) {
      const user = c.get("user");
      const identity = user?.kind === "google" ? `user:${user.id}` : `ip:${clientIp(c)}`;
      const key = `${binding}:${identity}`;
      const result = await limiter.limit({ key });
      if (!result.success) throw tooMany("Too many requests in a short time. Slow down.");
    }
    await next();
  });
}

/** Burst limit keyed only by IP (for unauthenticated routes). */
export function burstIp(binding: "AUTH_LIMITER" | "ANON_LIMITER") {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[binding];
    if (limiter !== undefined) {
      const key = `${binding}:ip:${clientIp(c)}`;
      const result = await limiter.limit({ key });
      if (!result.success) throw tooMany("Too many requests in a short time. Slow down.");
    }
    await next();
  });
}

import { Hono } from "hono";
import { z } from "zod";
import { authTokenSchema, QUOTAS } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { parseJson, parseQuery } from "../lib/http";
import { invalid } from "../lib/errors";
import { burstIp, quotaByIp, requireUser } from "../middleware/auth";
import {
  createAnonymousSession,
  exchangeAuthCode,
  finishGoogleAuth,
  startGoogleAuth,
} from "../services/auth";
import { findOAuthState } from "../db/oauth";
import { toUserProfile, findUserById } from "../db/users";

const startQuerySchema = z.object({
  challenge: z.string().min(20).max(128),
  state: z.string().min(8).max(128),
  redirect: z.string().url().max(500),
});

const callbackQuerySchema = z.object({
  code: z.string().min(1).max(1_000),
  state: z.string().min(8).max(128),
});

const routes = new Hono<AppEnv>();

routes.post(
  "/anon",
  burstIp("ANON_LIMITER"),
  quotaByIp("anon-create", QUOTAS.anonCreatePerHour),
  async (c) => {
    return c.json(await createAnonymousSession(c.env));
  },
);

routes.get(
  "/google/start",
  burstIp("AUTH_LIMITER"),
  quotaByIp("auth", QUOTAS.authPerHour),
  async (c) => {
    const query = parseQuery(c.req.query(), startQuerySchema);
    const url = await startGoogleAuth(c.env, c.req.url, query);
    return c.redirect(url, 302);
  },
);

routes.get(
  "/google/callback",
  burstIp("AUTH_LIMITER"),
  quotaByIp("auth", QUOTAS.authPerHour),
  async (c) => {
    const query = parseQuery(c.req.query(), callbackQuerySchema);
    const pending = await findOAuthState(c.env.DB, query.state, new Date().toISOString());
    if (pending === null) throw invalid("This sign-in link expired. Try again.");

    try {
      const target = await finishGoogleAuth(c.env, c.req.url, query.code, query.state);
      return c.redirect(target, 302);
    } catch (error) {
      const target = new URL(pending.redirect_uri);
      target.searchParams.set("error", error instanceof Error ? error.message : "Sign-in failed.");
      target.searchParams.set("state", query.state);
      return c.redirect(target.toString(), 302);
    }
  },
);

routes.post("/token", burstIp("AUTH_LIMITER"), quotaByIp("auth", QUOTAS.authPerHour), async (c) => {
  const input = await parseJson(c.req.raw, authTokenSchema);
  const caller = c.get("user");
  const anonUserId = caller?.kind === "anon" ? caller.id : undefined;
  return c.json(await exchangeAuthCode(c.env, input, anonUserId));
});

routes.get("/session", requireUser, async (c) => {
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  const row = await findUserById(c.env.DB, user.id);
  if (row === null) throw new Error("authenticated user missing");
  return c.json({ user: toUserProfile(row) });
});

export default routes;

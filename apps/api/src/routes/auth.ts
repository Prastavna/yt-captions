import { Hono } from "hono";
import { z } from "zod";
import { authTokenSchema, anonIdSchema } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { parseJson, parseQuery } from "../lib/http";
import { invalid } from "../lib/errors";
import { requireUser } from "../middleware/auth";
import { exchangeAuthCode, finishGoogleAuth, startGoogleAuth } from "../services/auth";
import { findOAuthState } from "../db/oauth";
import { toUserProfile, findUserById } from "../db/users";

const startQuerySchema = z.object({
  challenge: z.string().min(20).max(128),
  state: z.string().min(8).max(128),
  redirect: z.string().url().max(500),
  anonId: anonIdSchema.optional(),
});

const callbackQuerySchema = z.object({
  code: z.string().min(1).max(1_000),
  state: z.string().min(8).max(128),
});

const routes = new Hono<AppEnv>();

routes.get("/google/start", async (c) => {
  const query = parseQuery(c.req.query(), startQuerySchema);
  const url = await startGoogleAuth(c.env, c.req.url, query);
  return c.redirect(url, 302);
});

routes.get("/google/callback", async (c) => {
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
});

routes.post("/token", async (c) => {
  const input = await parseJson(c.req.raw, authTokenSchema);
  return c.json(await exchangeAuthCode(c.env, input));
});

routes.get("/session", requireUser, async (c) => {
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  const row = await findUserById(c.env.DB, user.id);
  if (row === null) throw new Error("authenticated user missing");
  return c.json({ user: toUserProfile(row) });
});

export default routes;

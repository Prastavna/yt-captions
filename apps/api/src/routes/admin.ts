import { Hono } from "hono";
import { z } from "zod";
import { CAPTION_STATUSES, moderationActionSchema, type CaptionStatus } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { parseJson, parseLimit, parseQuery } from "../lib/http";
import { requireAdmin } from "../middleware/auth";
import { listQueue } from "../services/captions";
import { moderateCaption } from "../services/moderation";
import { rebuildLeaderboard } from "../db/leaderboard";

const queueQuerySchema = z.object({
  status: z.enum(CAPTION_STATUSES).default("pending"),
  limit: z.string().optional(),
});

const routes = new Hono<AppEnv>();

routes.use("*", requireAdmin);

routes.get("/queue", async (c) => {
  const query = parseQuery(c.req.query(), queueQuerySchema);
  const limit = parseLimit(query.limit, 50, 100);
  const captions = await listQueue(c.env.DB, query.status as CaptionStatus, limit);
  return c.json({ captions });
});

routes.post("/moderate", async (c) => {
  const input = await parseJson(c.req.raw, moderationActionSchema);
  const caption = await moderateCaption(c.env.DB, "admin", input);
  return c.json({ caption });
});

routes.post("/leaderboard/rebuild", async (c) => {
  const count = await rebuildLeaderboard(c.env.DB);
  return c.json({ rebuilt: count });
});

export default routes;

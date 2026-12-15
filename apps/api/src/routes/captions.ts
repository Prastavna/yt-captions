import { Hono } from "hono";
import { z } from "zod";
import {
  createCaptionSchema,
  createReportSchema,
  createVoteSchema,
  LIMITS,
  QUOTAS,
  READ_LIMITS,
  updateCaptionSchema,
  VIDEO_ID_PATTERN,
  type ApiErrorBody,
} from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { parseJson, parseLimit, parseQuery } from "../lib/http";
import { burst, quota, requireUser } from "../middleware/auth";
import {
  createCaption,
  deleteCaption,
  getCaption,
  listCaptions,
  summaries,
  updateCaption,
} from "../services/captions";
import { applyVote, retractVote } from "../services/votes";
import { reportCaption } from "../services/reports";

const listQuerySchema = z.object({
  videoId: z.string().regex(VIDEO_ID_PATTERN, "invalid YouTube video id"),
  lang: z.string().min(2).max(LIMITS.maxLanguageChars).optional(),
  limit: z.string().optional(),
});

const routes = new Hono<AppEnv>();

routes.get("/", burst("READ_LIMITER"), async (c) => {
  const query = parseQuery(c.req.query(), listQuerySchema);
  const limit = parseLimit(query.limit, READ_LIMITS.defaultLimit, READ_LIMITS.maxLimit);
  const rows = await listCaptions(
    c.env.DB,
    {
      videoId: query.videoId,
      language: query.lang ?? null,
      limit,
    },
    c.get("user"),
  );
  return c.json({ captions: summaries(rows, c.get("user")?.id ?? null) });
});

routes.get("/:id", burst("READ_LIMITER"), async (c) => {
  const caption = await getCaption(c.env.DB, c.req.param("id"), c.get("user"));
  return c.json({ caption });
});

routes.post(
  "/",
  requireUser,
  burst("SUBMIT_LIMITER"),
  quota("submit", QUOTAS.submitPerHour),
  async (c) => {
    const input = await parseJson(c.req.raw, createCaptionSchema);
    const user = c.get("user");
    if (user === undefined) throw new Error("requireUser did not set a user");
    const caption = await createCaption(c.env.DB, user, input);
    return c.json({ caption }, 201);
  },
);

routes.put("/:id", requireUser, quota("edit", QUOTAS.editPerHour), async (c) => {
  const input = await parseJson(c.req.raw, updateCaptionSchema);
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  const caption = await updateCaption(c.env.DB, user, c.req.param("id"), {
    title: input.title,
    segments: input.segments,
  });
  return c.json({ caption });
});

routes.delete("/:id", requireUser, quota("edit", QUOTAS.editPerHour), async (c) => {
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  await deleteCaption(c.env.DB, user, c.req.param("id"));
  return c.json({ ok: true });
});

routes.post(
  "/:id/vote",
  requireUser,
  burst("VOTE_LIMITER"),
  quota("vote", QUOTAS.votePerHour),
  async (c) => {
    const input = await parseJson(c.req.raw, createVoteSchema);
    const user = c.get("user");
    if (user === undefined) throw new Error("requireUser did not set a user");
    return c.json(await applyVote(c.env.DB, user, c.req.param("id"), input.value));
  },
);

routes.delete(
  "/:id/vote",
  requireUser,
  burst("VOTE_LIMITER"),
  quota("vote", QUOTAS.votePerHour),
  async (c) => {
    const user = c.get("user");
    if (user === undefined) throw new Error("requireUser did not set a user");
    return c.json(await retractVote(c.env.DB, user, c.req.param("id")));
  },
);

routes.post(
  "/:id/report",
  requireUser,
  burst("REPORT_LIMITER"),
  quota("report", QUOTAS.reportPerHour),
  async (c) => {
    const input = await parseJson(c.req.raw, createReportSchema);
    const user = c.get("user");
    if (user === undefined) throw new Error("requireUser did not set a user");
    return c.json(await reportCaption(c.env.DB, user, c.req.param("id"), input.reason));
  },
);

export type CaptionError = ApiErrorBody;
export default routes;

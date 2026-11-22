import { Hono } from "hono";
import { VIDEO_ID_PATTERN } from "@yt-captions/shared";
import type { AppEnv } from "../types";
import { invalid } from "../lib/errors";
import { listPublishedLanguages } from "../db/captions";

const routes = new Hono<AppEnv>();

routes.get("/:videoId/languages", async (c) => {
  const videoId = c.req.param("videoId");
  if (!VIDEO_ID_PATTERN.test(videoId)) throw invalid("invalid YouTube video id");
  const languages = await listPublishedLanguages(c.env.DB, videoId);
  return c.json({ languages });
});

export default routes;

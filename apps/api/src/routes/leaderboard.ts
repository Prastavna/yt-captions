import { Hono } from "hono";
import type { AppEnv } from "../types";
import { listLeaderboard } from "../db/leaderboard";

const routes = new Hono<AppEnv>();

routes.get("/", async (c) => {
  return c.json(await listLeaderboard(c.env.DB));
});

export default routes;

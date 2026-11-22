import { Hono } from "hono";
import type { AppEnv } from "../types";
import { burst } from "../middleware/auth";
import { listLeaderboard } from "../db/leaderboard";

const routes = new Hono<AppEnv>();

routes.get("/", burst("READ_LIMITER"), async (c) => {
  return c.json(await listLeaderboard(c.env.DB));
});

export default routes;

import { Hono } from "hono";
import type { AppEnv } from "../types";

export const API_VERSION = "0.1.0";

const routes = new Hono<AppEnv>();

routes.get("/health", async (c) => {
  let database: "ok" | "error" = "ok";
  try {
    await c.env.DB.prepare("SELECT 1").first();
  } catch {
    database = "error";
  }

  return c.json(
    {
      ok: true,
      version: API_VERSION,
      environment: c.env.ENVIRONMENT ?? "development",
      database,
    },
    200,
  );
});

export default routes;

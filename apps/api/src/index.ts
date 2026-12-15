import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { HTTPException } from "hono/http-exception";
import { ANON_TOKEN_HEADER } from "@yt-captions/shared";
import type { Env } from "./types";
import { ApiError, errorBody } from "./lib/errors";
import { identify } from "./middleware/auth";
import { purgeOldQuotas, hourWindow } from "./db/quota";
import { purgeExpiredAuth } from "./db/oauth";
import { rebuildLeaderboard } from "./db/leaderboard";
import captions from "./routes/captions";
import videos from "./routes/videos";
import me from "./routes/me";
import leaderboard from "./routes/leaderboard";
import auth from "./routes/auth";
import admin from "./routes/admin";
import health from "./routes/health";
import legal from "./routes/legal";

const app = new Hono<{ Bindings: Env; Variables: { user?: import("./types").AuthUser } }>();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", ANON_TOKEN_HEADER],
    exposeHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining"],
    maxAge: 86_400,
  }),
);

app.use(
  "*",
  logger((message, ...rest) => {
    console.log(message, ...rest);
  }),
);

app.use("/v1/*", identify);

app.get("/", (c) =>
  c.json({
    name: c.env.PUBLIC_APP_NAME ?? "YT Captions",
    version: "0.1.0",
    docs: "/v1/health",
    legal: ["/privacy", "/terms", "/dmca"],
  }),
);

app.route("/", health);
app.route("/", legal);
app.route("/v1", health);

app.route("/v1/captions", captions);
app.route("/v1/videos", videos);
app.route("/v1/me", me);
app.route("/v1/leaderboard", leaderboard);
app.route("/v1/auth", auth);
app.route("/v1/admin", admin);

app.notFound((c) => c.json({ error: "Not found.", code: "NOT_FOUND" }, 404));

app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.message, code: error.code }, error.status);
  }
  if (error instanceof HTTPException) {
    return c.json({ error: error.message, code: "HTTP_ERROR" }, error.status);
  }
  console.error("unhandled API error", error);
  return c.json(errorBody(error), 500);
});

export async function runScheduled(env: Env): Promise<void> {
  await rebuildLeaderboard(env.DB);
  await purgeOldQuotas(env.DB, hourWindow() - 48);
  await purgeExpiredAuth(env.DB, new Date().toISOString());
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;

export { app };

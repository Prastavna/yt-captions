import { Hono } from "hono";
import type { AppEnv } from "../types";
import { requireUser } from "../middleware/auth";
import { listMine } from "../services/captions";
import { findUserById, toUserProfile } from "../db/users";

const routes = new Hono<AppEnv>();

routes.get("/", requireUser, async (c) => {
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  const row = await findUserById(c.env.DB, user.id);
  if (row === null) throw new Error("authenticated user missing");
  return c.json({ user: toUserProfile(row) });
});

routes.get("/submissions", requireUser, async (c) => {
  const user = c.get("user");
  if (user === undefined) throw new Error("requireUser did not set a user");
  const captions = await listMine(c.env.DB, user);
  return c.json({ captions });
});

export default routes;

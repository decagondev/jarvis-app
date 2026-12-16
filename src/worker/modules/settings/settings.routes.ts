import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { DEFAULT_SETTINGS, settingsSchema } from "../../../shared/validators/settings";
import { userSettings } from "../../db/schema";
import type { AuthedEnv } from "../../types";

/** The signed-in user's preferences. Every query is scoped by the session's user id, never by input. */
export const settingsRoutes = new Hono<AuthedEnv>()
  .get("/", async (c) => {
    const row = await c
      .get("db")
      .select({ theme: userSettings.theme })
      .from(userSettings)
      .where(eq(userSettings.userId, c.get("user").id))
      .get();
    return c.json(row ?? DEFAULT_SETTINGS, 200);
  })
  .put("/", zValidator("json", settingsSchema), async (c) => {
    const settings = c.req.valid("json");
    const userId = c.get("user").id;
    await c
      .get("db")
      .insert(userSettings)
      .values({ userId, ...settings, updatedAt: new Date() })
      .onConflictDoUpdate({ target: userSettings.userId, set: { ...settings, updatedAt: new Date() } });
    return c.json(settings, 200);
  });

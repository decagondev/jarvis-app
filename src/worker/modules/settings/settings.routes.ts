import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { DEFAULT_SETTINGS, type Settings, settingsUpdateSchema } from "../../../shared/validators/settings";
import { providerConnections, userSettings } from "../../db/schema";
import type { AuthedEnv, Db } from "../../types";

const columns = {
  theme: userSettings.theme,
  defaultConnectionId: userSettings.defaultConnectionId,
  defaultModelId: userSettings.defaultModelId,
  voiceAutoSend: userSettings.voiceAutoSend,
};

async function read(db: Db, userId: string): Promise<Settings> {
  const row = await db.select(columns).from(userSettings).where(eq(userSettings.userId, userId)).get();
  if (!row) return DEFAULT_SETTINGS;
  // A model without its connection (the connection was deleted) is meaningless.
  return row.defaultConnectionId ? row : { ...row, defaultModelId: null };
}

/** The signed-in user's preferences. Every query is scoped by the session's user id, never by input. */
export const settingsRoutes = new Hono<AuthedEnv>()
  .get("/", async (c) => c.json(await read(c.get("db"), c.get("user").id), 200))
  .put("/", zValidator("json", settingsUpdateSchema), async (c) => {
    const update = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user").id;
    if (update.defaultConnectionId) {
      // The default must be one of the caller's own connections (no pointing at someone else's).
      const owned = await db
        .select({ id: providerConnections.id })
        .from(providerConnections)
        .where(and(eq(providerConnections.id, update.defaultConnectionId), eq(providerConnections.userId, userId)))
        .get();
      if (!owned) {
        return c.json(
          { error: "invalid_input" as const, field: "defaultConnectionId", message: "Choose one of your connections" },
          400,
        );
      }
    }
    // Clearing the connection clears the model with it.
    const patch = update.defaultConnectionId === null ? { ...update, defaultModelId: null } : update;
    await db
      .insert(userSettings)
      .values({ userId, ...DEFAULT_SETTINGS, ...patch, updatedAt: new Date() })
      .onConflictDoUpdate({ target: userSettings.userId, set: { ...patch, updatedAt: new Date() } });
    return c.json(await read(db, userId), 200);
  });

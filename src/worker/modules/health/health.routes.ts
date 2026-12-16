import { Hono } from "hono";
import { sql } from "drizzle-orm";
import type { AppEnv } from "../../types";

/** Liveness plus a D1 round trip, so a deploy with a broken database binding is caught by the smoke test. */
export const healthRoutes = new Hono<AppEnv>().get("/", async (c) => {
  try {
    await c.get("db").run(sql`SELECT 1`);
    return c.json({ status: "ok" as const, db: "connected" as const, timestamp: new Date().toISOString() }, 200);
  } catch (err) {
    console.error("health: D1 check failed", err);
    return c.json({ status: "error" as const, db: "disconnected" as const }, 503);
  }
});

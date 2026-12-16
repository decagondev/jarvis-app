import { createMiddleware } from "hono/factory";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema";
import type { AppEnv } from "../types";

/**
 * Creates the Drizzle client for each request from that request's D1 binding.
 * Never create it at module scope: bindings only exist inside a request (RISK-01).
 */
export const dbMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("db", drizzle(c.env.DB, { schema }));
  await next();
});

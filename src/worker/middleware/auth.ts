import { createMiddleware } from "hono/factory";
import { createAuth } from "../lib/auth";
import type { AppEnv } from "../types";

/**
 * The only API paths reachable without signing in. Everything else under /api is denied by default,
 * so a route added later is protected unless someone deliberately lists it here (route-table test).
 */
const PUBLIC_EXACT = new Set(["/api/health", "/api/config"]);
// /api/admin/ answers 404 unless a rotation token is set, and then needs it (S27: admin.routes.ts).
const PUBLIC_PREFIXES = ["/api/auth/", "/api/admin/"];

export const isPublicPath = (path: string) => PUBLIC_EXACT.has(path) || PUBLIC_PREFIXES.some((p) => path.startsWith(p));

/** Resolves the session (if any) for the request and stores the user on the context. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);
  if (c.req.header("cookie") && !c.req.path.startsWith("/api/auth/")) {
    try {
      const session = await createAuth(c.env, c.get("db")).api.getSession({ headers: c.req.raw.headers });
      if (session) {
        const { id, name, email, image } = session.user;
        c.set("user", { id, name, email, image: image ?? null });
      }
    } catch (err) {
      console.error("session lookup failed", err);
    }
  }
  await next();
});

/** Default deny: 401 for any non-public API path without a signed-in user. */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!isPublicPath(c.req.path) && !c.get("user")) return c.json({ error: "unauthorized" as const }, 401);
  await next();
});

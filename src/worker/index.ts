import { Hono } from "hono";
import { dbMiddleware } from "./middleware/db";
import { healthRoutes } from "./modules/health/health.routes";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.use("/api/*", dbMiddleware);

// Routes are chained so `AppType` carries every route's types to the client (RISK-15).
const apiRoutes = app.basePath("/api").route("/health", healthRoutes);

// Unknown /api paths get JSON, not the SPA's index.html.
app.notFound((c) => c.json({ error: "not_found" as const }, 404));

export type AppType = typeof apiRoutes;
export default app;

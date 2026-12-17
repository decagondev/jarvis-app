import { Hono } from "hono";
import { createAuth } from "./lib/auth";
import { requireUser, sessionMiddleware } from "./middleware/auth";
import { containerMiddleware } from "./middleware/container";
import { dbMiddleware } from "./middleware/db";
import { adminRoutes } from "./modules/admin/admin.routes";
import { assistantsRoutes } from "./modules/assistants/assistants.routes";
import { attachmentsRoutes } from "./modules/attachments/attachments.routes";
import { configRoutes, meRoutes } from "./modules/auth/auth.routes";
import { chatRoutes } from "./modules/chat/chat.routes";
import { connectionsRoutes } from "./modules/connections/connections.routes";
import { conversationsRoutes } from "./modules/conversations/conversations.routes";
import { healthRoutes } from "./modules/health/health.routes";
import { memoriesRoutes } from "./modules/memories/memories.routes";
import { settingsRoutes } from "./modules/settings/settings.routes";
import { sttRoutes } from "./modules/speech/stt.routes";
import { ttsRoutes } from "./modules/speech/tts.routes";
import { usageRoutes } from "./modules/usage/usage.routes";
import { webRoutes } from "./modules/web/web.routes";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

// Order matters: DB → session → default-deny guard → per-request container, for every API request.
app.use("/api/*", dbMiddleware, sessionMiddleware, requireUser, containerMiddleware);

// Better Auth owns /api/auth/* (sign-up, sign-in, sign-out, session).
app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env, c.get("db")).handler(c.req.raw));

// Routes are chained so `AppType` carries every route's types to the client (RISK-15).
const apiRoutes = app
  .basePath("/api")
  .route("/health", healthRoutes)
  .route("/config", configRoutes)
  .route("/me", meRoutes)
  .route("/settings", settingsRoutes)
  .route("/connections", connectionsRoutes)
  .route("/chat", chatRoutes)
  .route("/conversations", conversationsRoutes)
  .route("/attachments", attachmentsRoutes)
  .route("/assistants", assistantsRoutes)
  .route("/memories", memoriesRoutes)
  .route("/web", webRoutes)
  .route("/usage", usageRoutes)
  .route("/stt", sttRoutes)
  .route("/tts", ttsRoutes)
  .route("/admin", adminRoutes);

// Unknown /api paths get JSON, not the SPA's index.html (after the guard, so only signed-in users see 404s).
app.notFound((c) => c.json({ error: "not_found" as const }, 404));

export type AppType = typeof apiRoutes;
export default app;

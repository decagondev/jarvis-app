import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { STT_ENGINES } from "../../../shared/speech/stt-engines";
import { TTS_ENGINES } from "../../../shared/speech/tts-engines";
import { DEFAULT_SETTINGS, type Settings, settingsUpdateSchema } from "../../../shared/validators/settings";
import { assistants, providerConnections, userSettings } from "../../db/schema";
import type { AuthedEnv, Db } from "../../types";

const columns = {
  theme: userSettings.theme,
  defaultConnectionId: userSettings.defaultConnectionId,
  defaultModelId: userSettings.defaultModelId,
  voiceAutoSend: userSettings.voiceAutoSend,
  sttEngine: userSettings.sttEngine,
  sttConnectionId: userSettings.sttConnectionId,
  sttModel: userSettings.sttModel,
  sttLanguage: userSettings.sttLanguage,
  ttsAutoSpeak: userSettings.ttsAutoSpeak,
  ttsVoice: userSettings.ttsVoice,
  ttsRate: userSettings.ttsRate,
  ttsPitch: userSettings.ttsPitch,
  ttsEngine: userSettings.ttsEngine,
  ttsConnectionId: userSettings.ttsConnectionId,
  ttsModel: userSettings.ttsModel,
  voiceSilenceMs: userSettings.voiceSilenceMs,
  vadEngine: userSettings.vadEngine,
  bargeIn: userSettings.bargeIn,
  wakeWord: userSettings.wakeWord,
  wakeSensitivity: userSettings.wakeSensitivity,
  assistantId: userSettings.assistantId,
};

/** The settings columns, for other modules that read a user's settings. */
export const settingsColumns = columns;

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
    if (update.assistantId) {
      // The active assistant must be one of the caller's own (S22).
      const mine = await db
        .select({ id: assistants.id })
        .from(assistants)
        .where(and(eq(assistants.id, update.assistantId), eq(assistants.userId, userId)))
        .get();
      if (!mine) {
        return c.json(
          { error: "invalid_input" as const, field: "assistantId", message: "Choose one of your assistants" },
          400,
        );
      }
    }
    // Speech engines may only use one of the caller's own server connections, of the engine's provider.
    for (const [field, idValue, engine] of [
      ["sttConnectionId", update.sttConnectionId, update.sttEngine && STT_ENGINES[update.sttEngine]],
      ["ttsConnectionId", update.ttsConnectionId, update.ttsEngine && TTS_ENGINES[update.ttsEngine]],
    ] as const) {
      if (!idValue) continue;
      const saved = engine ? null : await read(db, userId);
      const info =
        engine || (field === "sttConnectionId" ? STT_ENGINES[saved!.sttEngine] : TTS_ENGINES[saved!.ttsEngine]);
      const conn = await db
        .select({ kind: providerConnections.kind, transport: providerConnections.transport })
        .from(providerConnections)
        .where(and(eq(providerConnections.id, idValue), eq(providerConnections.userId, userId)))
        .get();
      if (!conn || conn.transport !== "server" || conn.kind !== info.provider) {
        return c.json(
          {
            error: "invalid_input" as const,
            field,
            message: info.provider
              ? `Choose one of your ${info.label} connections`
              : `${info.label} needs no connection`,
          },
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

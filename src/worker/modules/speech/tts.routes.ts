import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { TTS_MAX_CHARS } from "../../../shared/speech/tts-engines";
import { DEFAULT_SETTINGS } from "../../../shared/validators/settings";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { userSettings } from "../../db/schema";
import type { AuthedEnv } from "../../types";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { settingsColumns } from "../settings/settings.routes";
import { speakForUser, type TtsFailure, voicesForUser } from "./tts.service";

export const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, "Nothing to say").max(TTS_MAX_CHARS, `Keep it under ${TTS_MAX_CHARS} characters`),
  /** Preview a voice without saving it. */
  voice: z.string().min(1).max(300).optional(),
});

async function context(c: Context<AuthedEnv>) {
  const userId = c.get("user").id;
  const settings =
    (await c.get("db").select(settingsColumns).from(userSettings).where(eq(userSettings.userId, userId)).get()) ??
    DEFAULT_SETTINGS;
  const container = c.get("container");
  return {
    deps: { connections: connectionDeps(c), speech: container.speech, speechDeps: container.speechDeps },
    userId,
    settings,
  };
}

function failure(c: Context<AuthedEnv>, f: TtsFailure) {
  return f.error === "provider_error"
    ? c.json({ error: f.error, kind: f.providerError.kind, message: f.providerError.message }, 502)
    : c.json({ error: f.error, message: f.message }, 400);
}

/**
 * `POST /api/tts` streams spoken audio for `text` with the user's engine, voice and key.
 * `GET /api/tts/voices` lists that engine's voices. Nothing is stored.
 */
export const ttsRoutes = new Hono<AuthedEnv>()
  .onError((err, c) => {
    if (err instanceof VaultConfigError) return c.json({ error: "vault_not_configured" as const }, 503);
    if (err instanceof VaultOpenError) return c.json({ error: "key_unreadable" as const }, 409);
    if (err instanceof ConnectionInputError) {
      return c.json({ error: "invalid_input" as const, message: err.message }, 400);
    }
    throw err;
  })
  .post("/", zValidator("json", ttsRequestSchema), async (c) => {
    const { deps, userId, settings } = await context(c);
    const result = await speakForUser(deps, userId, settings, c.req.valid("json"), c.req.raw.signal);
    if (!result.ok) return failure(c, result);
    return new Response(result.audio.stream, {
      headers: { "content-type": result.audio.contentType, "cache-control": "no-store", "x-tts-engine": result.engine },
    });
  })
  .get("/voices", async (c) => {
    const { deps, userId, settings } = await context(c);
    const result = await voicesForUser(deps, userId, settings, c.req.raw.signal);
    if (!result.ok) return failure(c, result);
    return c.json({ engine: result.engine, voices: result.voices }, 200);
  });

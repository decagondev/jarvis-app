import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { TTS_ENGINE_IDS, TTS_MAX_CHARS } from "../../../shared/speech/tts-engines";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { rateLimit } from "../../middleware/rate-limit";
import type { AuthedEnv } from "../../types";
import { settingsFor } from "../assistants/assistants.service";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { recordTtsUsage } from "../usage/record";
import { speakForUser, type TtsFailure, voicesForUser } from "./tts.service";

export const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, "Nothing to say").max(TTS_MAX_CHARS, `Keep it under ${TTS_MAX_CHARS} characters`),
  /** Preview a voice without saving it. */
  voice: z.string().min(1).max(300).optional(),
  /** Speak with this assistant's voice (S22); defaults to the active assistant. */
  assistantId: z.string().min(1).max(100).optional(),
  /** Sample an engine before it's saved (S43), with one of the user's own connections when it needs one. */
  engine: z.enum(TTS_ENGINE_IDS).optional(),
  connectionId: z.string().min(1).max(100).optional(),
});

/**
 * The settings to speak with: the active assistant's voice on top of the user's (S22), or a named assistant's.
 * `raw` keeps the user's own settings, for Voice settings' voice list.
 */
async function context(c: Context<AuthedEnv>, opts: { assistantId?: string; raw?: boolean } = {}) {
  const userId = c.get("user").id;
  const chosen = await settingsFor(c.get("db"), userId, opts.assistantId);
  const settings = opts.raw ? chosen.raw : chosen.settings;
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
  .post("/", rateLimit("tts"), zValidator("json", ttsRequestSchema), async (c) => {
    const input = c.req.valid("json");
    const { deps, userId, settings: chosen } = await context(c, { assistantId: input.assistantId });
    // A sample of an unsaved engine speaks with it instead; the connection is checked as the user's own below.
    const settings =
      input.engine && input.engine !== chosen.ttsEngine
        ? { ...chosen, ttsEngine: input.engine, ttsConnectionId: input.connectionId ?? null, ttsModel: null }
        : input.connectionId
          ? { ...chosen, ttsConnectionId: input.connectionId }
          : chosen;
    const result = await speakForUser(deps, userId, settings, input, c.req.raw.signal);
    if (!result.ok) return failure(c, result);
    await recordTtsUsage(c.get("db"), userId, result.engine, result.model, input.text.length, result.firstAudioMs);
    return new Response(result.audio.stream, {
      headers: { "content-type": result.audio.contentType, "cache-control": "no-store", "x-tts-engine": result.engine },
    });
  })
  .get("/voices", async (c) => {
    const assistantId = c.req.query("assistantId") || undefined;
    const { deps, userId, settings } = await context(c, { assistantId, raw: !assistantId });
    const result = await voicesForUser(deps, userId, settings, c.req.raw.signal);
    if (!result.ok) return failure(c, result);
    return c.json({ engine: result.engine, voices: result.voices }, 200);
  });

import { Hono } from "hono";
import { STT_MAX_BYTES, sttAudioType } from "../../../shared/speech/stt-engines";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { rateLimit } from "../../middleware/rate-limit";
import type { AuthedEnv } from "../../types";
import { settingsFor } from "../assistants/assistants.service";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { recordSttUsage } from "../usage/record";
import { transcribeForUser } from "./stt.service";

/** Reads at most `max` bytes, whatever Content-Length claims; null when the body is larger. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const tooLarge = { error: "too_large" as const, message: "That recording is too long. Keep it under a few minutes." };

/**
 * `POST /api/stt`: the request body is the recording itself (Content-Type audio/webm, ogg, wav, mp4 or
 * mpeg). Transcribed with the user's chosen engine and key; nothing is stored.
 */
export const sttRoutes = new Hono<AuthedEnv>()
  .onError((err, c) => {
    if (err instanceof VaultConfigError) return c.json({ error: "vault_not_configured" as const }, 503);
    if (err instanceof VaultOpenError) return c.json({ error: "key_unreadable" as const }, 409);
    if (err instanceof ConnectionInputError) {
      return c.json({ error: "invalid_input" as const, message: err.message }, 400);
    }
    throw err;
  })
  .post("/", rateLimit("stt"), async (c) => {
    const mimeType = sttAudioType(c.req.header("content-type"));
    if (!mimeType) {
      return c.json({ error: "unsupported_audio" as const, message: "Send webm, ogg, wav, mp4 or mp3 audio." }, 415);
    }
    if (Number(c.req.header("content-length") ?? 0) > STT_MAX_BYTES) return c.json(tooLarge, 413);
    const bytes = await readCapped(c.req.raw.body, STT_MAX_BYTES);
    if (!bytes) return c.json(tooLarge, 413);
    if (bytes.byteLength === 0) return c.json({ error: "no_audio" as const, message: "No audio was sent." }, 400);

    const db = c.get("db");
    const userId = c.get("user").id;
    // The active assistant's speech-to-text on top of the user's settings (S22).
    const { settings } = await settingsFor(db, userId);
    const container = c.get("container");
    const result = await transcribeForUser(
      { connections: connectionDeps(c), speech: container.speech, speechDeps: container.speechDeps },
      userId,
      settings,
      { bytes: bytes.buffer as ArrayBuffer, mimeType },
      c.req.raw.signal,
    );
    if (!result.ok) {
      return result.error === "no_connection"
        ? c.json({ error: result.error, message: result.message }, 400)
        : c.json({ error: result.error, kind: result.providerError.kind, message: result.providerError.message }, 502);
    }
    const { text, language, durationSec } = result.transcript;
    await recordSttUsage(db, userId, result.engine, settings.sttModel, durationSec ?? null);
    return c.json({ text, language: language ?? null, durationSec: durationSec ?? null, engine: result.engine }, 200);
  });

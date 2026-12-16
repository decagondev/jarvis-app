import type { ProviderError } from "../../../shared/errors";
import { RETRY_KINDS, type RetryOptions, withRetry } from "../../../shared/net/retry";
import { SpeechError, type Transcript } from "../../../shared/ports/speech";
import { FALLBACK_SERVER_STT, type SttEngineId, whisperLanguage } from "../../../shared/speech/stt-engines";
import type { Settings } from "../../../shared/validators/settings";
import type { SpeechDeps, SpeechEngineRegistry } from "../../speech/registry";
import { type ConnectionsDeps, connectionsService } from "../connections/connections.service";

export type TranscribeResult =
  | { ok: true; transcript: Transcript; engine: SttEngineId }
  | { ok: false; error: "no_connection"; message: string }
  | { ok: false; error: "provider_error"; providerError: ProviderError };

/**
 * Transcribes with the user's chosen server engine. "browser" means the browser could not recognise
 * speech itself, so the keyless fallback engine is used.
 */
export async function transcribeForUser(
  deps: { connections: ConnectionsDeps; speech: SpeechEngineRegistry; speechDeps: SpeechDeps; retry?: RetryOptions },
  userId: string,
  settings: Settings,
  audio: { bytes: ArrayBuffer; mimeType: string },
  signal: AbortSignal,
): Promise<TranscribeResult> {
  const id = settings.sttEngine === "browser" ? FALLBACK_SERVER_STT : settings.sttEngine;
  const engine = deps.speech.stt(id);
  if (!engine) throw new Error(`No speech-to-text engine registered for ${id}`);
  const model = settings.sttModel && engine.models.includes(settings.sttModel) ? settings.sttModel : engine.models[0];

  let conn = null;
  if (engine.provider) {
    const missing = {
      ok: false as const,
      error: "no_connection" as const,
      message: `Choose your ${engine.label} connection for speech-to-text in Settings → Voice.`,
    };
    if (!settings.sttConnectionId) return missing;
    const row = await deps.connections.repo.get(userId, settings.sttConnectionId);
    if (!row || row.kind !== engine.provider) return missing;
    conn = await connectionsService(deps.connections).resolve(row);
  }

  try {
    // Transcribing the same audio again is safe, so a busy or flaky provider gets two more tries (S27).
    const stt = engine.createSpeechToText({ conn, model }, deps.speechDeps);
    const transcript = await withRetry(
      () =>
        stt.transcribe(
          audio.bytes,
          { mimeType: audio.mimeType, language: whisperLanguage(settings.sttLanguage) },
          signal,
        ),
      retryableSpeech,
      { signal, ...deps.retry },
    );
    return { ok: true, transcript, engine: id };
  } catch (error) {
    if (error instanceof SpeechError) return { ok: false, error: "provider_error", providerError: error.error };
    throw error;
  }
}

/** A speech failure worth another try: the provider was busy, broken or unreachable. */
const retryableSpeech = (error: unknown) => error instanceof SpeechError && RETRY_KINDS.includes(error.error.kind);

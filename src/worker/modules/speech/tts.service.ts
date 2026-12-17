import type { ProviderError } from "../../../shared/errors";
import { RETRY_KINDS, type RetryOptions, withRetry } from "../../../shared/net/retry";
import { type SpeechAudio, SpeechError, type VoiceInfo } from "../../../shared/ports/speech";
import { ELEVENLABS_VOICE_ID, type TtsEngineId } from "../../../shared/speech/tts-engines";
import type { Settings } from "../../../shared/validators/settings";
import type { ResolvedConnection } from "../../providers/registry";
import type { SpeechDeps, SpeechEngineRegistry, TtsEngine } from "../../speech/registry";
import { type ConnectionsDeps, connectionsService } from "../connections/connections.service";

type Deps = {
  connections: ConnectionsDeps;
  speech: SpeechEngineRegistry;
  speechDeps: SpeechDeps;
  retry?: RetryOptions;
  now?: () => number;
};

export type TtsFailure =
  | { ok: false; error: "no_connection" | "no_voice"; message: string }
  | { ok: false; error: "provider_error"; providerError: ProviderError };

/** The browser engine never reaches the server; if it does (no speechSynthesis), keyless Workers AI speaks. */
export const FALLBACK_SERVER_TTS: TtsEngineId = "workers-ai";

async function resolveEngine(
  deps: Deps,
  userId: string,
  settings: Settings,
): Promise<{ ok: true; id: TtsEngineId; engine: TtsEngine; conn: ResolvedConnection | null } | TtsFailure> {
  const id = settings.ttsEngine === "browser" ? FALLBACK_SERVER_TTS : settings.ttsEngine;
  const engine = deps.speech.tts(id);
  if (!engine) throw new Error(`No text-to-speech engine registered for ${id}`);
  if (!engine.provider) return { ok: true, id, engine, conn: null };
  const missing = {
    ok: false as const,
    error: "no_connection" as const,
    message: `Choose your ${engine.label} connection for spoken replies in Settings → Voice.`,
  };
  if (!settings.ttsConnectionId) return missing;
  const row = await deps.connections.repo.get(userId, settings.ttsConnectionId);
  if (!row || row.kind !== engine.provider) return missing;
  return { ok: true, id, engine, conn: await connectionsService(deps.connections).resolve(row) };
}

/** The voices of the user's engine: its fixed list, or the provider's (ElevenLabs). */
export async function voicesForUser(
  deps: Deps,
  userId: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<{ ok: true; engine: TtsEngineId; voices: VoiceInfo[] } | TtsFailure> {
  const r = await resolveEngine(deps, userId, settings);
  if (!r.ok) return r;
  if (r.engine.voices) return { ok: true, engine: r.id, voices: [...r.engine.voices] };
  try {
    const voices = (await r.engine.createVoiceCatalog?.(r.conn, deps.speechDeps).voices(signal)) ?? [];
    return { ok: true, engine: r.id, voices };
  } catch (error) {
    if (error instanceof SpeechError) return { ok: false, error: "provider_error", providerError: error.error };
    throw error;
  }
}

/** Speaks `text` with the user's engine, voice (or `voice` to preview another) and speed. */
export async function speakForUser(
  deps: Deps,
  userId: string,
  settings: Settings,
  input: { text: string; voice?: string },
  signal: AbortSignal,
): Promise<{ ok: true; audio: SpeechAudio; engine: TtsEngineId; model: string; firstAudioMs: number } | TtsFailure> {
  const r = await resolveEngine(deps, userId, settings);
  if (!r.ok) return r;
  const wanted = input.voice ?? settings.ttsVoice ?? undefined;
  let voice: string | undefined;
  if (r.engine.voices) {
    // A voice from another engine (or none) falls back to this engine's first voice.
    voice = r.engine.voices.find((v) => v.id === wanted)?.id ?? r.engine.voices[0]?.id;
  } else if (wanted && ELEVENLABS_VOICE_ID.test(wanted)) {
    voice = wanted;
  }
  if (!voice)
    return { ok: false, error: "no_voice", message: "Choose a voice for spoken replies in Settings → Voice." };
  const model =
    settings.ttsModel && r.engine.models.includes(settings.ttsModel) ? settings.ttsModel : r.engine.models[0];
  try {
    // Speaking the same text again is safe, so a busy or flaky provider gets two more tries (S27).
    const tts = r.engine.createTextToSpeech(r.conn, deps.speechDeps);
    const now = deps.now ?? Date.now;
    const started = now();
    const audio = await withRetry(
      () => tts.synthesize(input.text, { model, voice, speed: settings.ttsRate }, signal),
      retryableSpeech,
      { signal, ...deps.retry },
    );
    return { ok: true, audio, engine: r.id, model, firstAudioMs: Math.max(0, Math.round(now() - started)) };
  } catch (error) {
    if (error instanceof SpeechError) return { ok: false, error: "provider_error", providerError: error.error };
    throw error;
  }
}

/** A speech failure worth another try: the provider was busy, broken or unreachable. */
const retryableSpeech = (error: unknown) => error instanceof SpeechError && RETRY_KINDS.includes(error.error.kind);

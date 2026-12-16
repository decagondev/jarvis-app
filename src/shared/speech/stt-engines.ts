// Speech-to-text engines as plain data, shared by the Worker (adapters are attached in
// src/worker/speech/registry.ts) and the Voice settings, which render from this list.
import type { ProviderKind } from "../providers/presets";

export const STT_ENGINE_IDS = ["browser", "workers-ai", "openai", "groq"] as const;
export type SttEngineId = (typeof STT_ENGINE_IDS)[number];

export interface SttEngineInfo {
  id: SttEngineId;
  label: string;
  description: string;
  /** browser: recognised in the page. server: the audio is posted to /api/stt. */
  runs: "browser" | "server";
  /** The provider connection this engine needs (its key is used), if any. */
  provider?: ProviderKind;
  /** Models to choose from; the first is the default. */
  models: readonly string[];
}

export const STT_ENGINES: Record<SttEngineId, SttEngineInfo> = {
  browser: {
    id: "browser",
    label: "This browser",
    description:
      "Free and instant, with words shown as you speak. Chrome, Edge and Safari only; Chrome and Edge send the audio to their own speech service.",
    runs: "browser",
    models: [],
  },
  "workers-ai": {
    id: "workers-ai",
    label: "Cloudflare Workers AI (Whisper)",
    description: "Works in every browser and needs no API key. Runs on the same Cloudflare account as Jarvis.",
    runs: "server",
    models: ["@cf/openai/whisper-large-v3-turbo"],
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    description: "Accurate transcription with your OpenAI connection's key.",
    runs: "server",
    provider: "openai",
    models: ["gpt-4o-mini-transcribe", "gpt-4o-transcribe", "whisper-1"],
  },
  groq: {
    id: "groq",
    label: "Groq (Whisper)",
    description: "Very fast Whisper with your Groq connection's key.",
    runs: "server",
    provider: "groq",
    models: ["whisper-large-v3-turbo", "whisper-large-v3"],
  },
};

/** Used when the browser engine is chosen but this browser has no recognition, and none is configured. */
export const FALLBACK_SERVER_STT: SttEngineId = "workers-ai";

/** Languages offered in Voice settings, as BCP 47 tags (browsers want these; Whisper takes the first part). */
export const STT_LANGUAGES = [
  ["en-GB", "English (UK)"],
  ["en-US", "English (US)"],
  ["es-ES", "Spanish"],
  ["fr-FR", "French"],
  ["de-DE", "German"],
  ["it-IT", "Italian"],
  ["pt-BR", "Portuguese (Brazil)"],
  ["nl-NL", "Dutch"],
  ["pl-PL", "Polish"],
  ["hi-IN", "Hindi"],
  ["ja-JP", "Japanese"],
  ["zh-CN", "Chinese (Mandarin)"],
] as const;

/** `en-GB` → `en`, the ISO 639-1 code Whisper-style APIs accept. */
export const whisperLanguage = (tag: string | null | undefined) => tag?.split("-")[0]?.toLowerCase() || undefined;

/** Audio the server accepts, by base MIME type (parameters such as `;codecs=opus` are ignored). */
export const STT_AUDIO_TYPES = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
} as const;
export type SttAudioType = keyof typeof STT_AUDIO_TYPES;

/** 10 MB: several minutes of compressed speech, well inside every engine's own limit. */
export const STT_MAX_BYTES = 10 * 1024 * 1024;

export function sttAudioType(contentType: string | null | undefined): SttAudioType | null {
  const base = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return base in STT_AUDIO_TYPES ? (base as SttAudioType) : null;
}

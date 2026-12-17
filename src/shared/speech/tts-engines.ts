// Text-to-speech engines as plain data, shared by the Worker (adapters in src/worker/speech/registry.ts)
// and Voice settings.
import type { VoiceInfo } from "../ports/speech";
import type { ProviderKind } from "../providers/presets";

export const TTS_ENGINE_IDS = ["browser", "workers-ai", "openai", "elevenlabs", "groq"] as const;
export type TtsEngineId = (typeof TTS_ENGINE_IDS)[number];

export interface TtsEngineInfo {
  id: TtsEngineId;
  label: string;
  description: string;
  runs: "browser" | "server";
  provider?: ProviderKind;
  /** Models to choose from; the first is the default. */
  models: readonly string[];
  /** A fixed voice list; absent means the voices are fetched from the provider. */
  voices?: readonly VoiceInfo[];
  /** The speed range the provider accepts. */
  speed: { min: number; max: number };
}

const OPENAI_VOICES = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"].map((id) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
}));

const AURA_VOICES: VoiceInfo[] = [
  ["asteria", "Asteria", "American"],
  ["luna", "Luna", "American"],
  ["stella", "Stella", "American"],
  ["athena", "Athena", "British"],
  ["hera", "Hera", "American"],
  ["orion", "Orion", "American"],
  ["arcas", "Arcas", "American"],
  ["perseus", "Perseus", "American"],
  ["angus", "Angus", "Irish"],
  ["orpheus", "Orpheus", "American"],
  ["helios", "Helios", "British"],
  ["zeus", "Zeus", "American"],
].map(([id, name, accent]) => ({ id, name, accent }));

/** Orpheus English voices on Groq (console.groq.com/docs/text-to-speech/orpheus). */
const ORPHEUS_VOICES: VoiceInfo[] = [
  ["autumn", "Autumn", "female"],
  ["diana", "Diana", "female"],
  ["hannah", "Hannah", "female"],
  ["austin", "Austin", "male"],
  ["daniel", "Daniel", "male"],
  ["troy", "Troy", "male"],
].map(([id, name, accent]) => ({ id, name, accent }));

export const TTS_ENGINES: Record<TtsEngineId, TtsEngineInfo> = {
  browser: {
    id: "browser",
    label: "This browser",
    description: "Free and instant, using the voices on this device. Quality varies by browser and system.",
    runs: "browser",
    models: [],
    speed: { min: 0.5, max: 2 },
  },
  "workers-ai": {
    id: "workers-ai",
    label: "Cloudflare Workers AI (Deepgram Aura)",
    description: "Natural voices with no API key, on the same Cloudflare account as Jarvis.",
    runs: "server",
    models: ["@cf/deepgram/aura-1"],
    voices: AURA_VOICES,
    speed: { min: 1, max: 1 },
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    description: "Expressive voices with your OpenAI connection's key.",
    runs: "server",
    provider: "openai",
    models: ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"],
    voices: OPENAI_VOICES,
    speed: { min: 0.5, max: 2 },
  },
  elevenlabs: {
    id: "elevenlabs",
    label: "ElevenLabs",
    description: "Very natural voices, including your own cloned ones, with your ElevenLabs key.",
    runs: "server",
    provider: "elevenlabs",
    models: ["eleven_flash_v2_5", "eleven_multilingual_v2", "eleven_turbo_v2_5"],
    speed: { min: 0.7, max: 1.2 },
  },
  groq: {
    id: "groq",
    label: "Groq (Orpheus)",
    description: "Fast, lively English voices with your Groq connection's key, the same one used for listening.",
    runs: "server",
    provider: "groq",
    models: ["canopylabs/orpheus-v1-english"],
    voices: ORPHEUS_VOICES,
    speed: { min: 1, max: 1 },
  },
};

/** The longest text one /api/tts request may carry (OpenAI's limit is 4,096 characters). */
export const TTS_MAX_CHARS = 4000;

/** ElevenLabs voice ids go into a URL path, so only their real shape is accepted. */
export const ELEVENLABS_VOICE_ID = /^[A-Za-z0-9]{8,64}$/;

export const clampSpeed = (engine: TtsEngineInfo, speed: number | undefined) =>
  Math.min(engine.speed.max, Math.max(engine.speed.min, speed ?? 1));

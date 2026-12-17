import type { FetchLike } from "../../shared/llm/http/url";
import type { SpeechToText, TextToSpeech, VoiceCatalog } from "../../shared/ports/speech";
import { STT_ENGINES, type SttEngineId, type SttEngineInfo } from "../../shared/speech/stt-engines";
import { TTS_ENGINES, type TtsEngineId, type TtsEngineInfo } from "../../shared/speech/tts-engines";
import { createElevenLabsTextToSpeech, createElevenLabsVoices } from "../adapters/elevenlabs/tts";
import { createGroqTextToSpeech } from "../adapters/groq/tts";
import { createOpenAICompatibleSpeechToText } from "../adapters/openai-compatible/stt";
import { createOpenAITextToSpeech } from "../adapters/openai-compatible/tts";
import { type AiLike, createWorkersAiSpeechToText } from "../adapters/workers-ai/stt";
import { createWorkersAiTextToSpeech } from "../adapters/workers-ai/tts";
import type { ResolvedConnection } from "../providers/registry";

export type SpeechDeps = { fetch: FetchLike; ai?: AiLike };

export interface SttEngine extends SttEngineInfo {
  /** `conn` is the opened connection for engines with a `provider`, otherwise null. */
  createSpeechToText(input: { conn: ResolvedConnection | null; model: string }, deps: SpeechDeps): SpeechToText;
}

export interface TtsEngine extends TtsEngineInfo {
  createTextToSpeech(conn: ResolvedConnection | null, deps: SpeechDeps): TextToSpeech;
  /** Present when the voices are fetched from the provider rather than listed in `voices`. */
  createVoiceCatalog?(conn: ResolvedConnection | null, deps: SpeechDeps): VoiceCatalog;
}

export interface SpeechEngineRegistry {
  stt(id: SttEngineId): SttEngine | undefined;
  listStt(): SttEngine[];
  tts(id: TtsEngineId): TtsEngine | undefined;
  listTts(): TtsEngine[];
}

const needs = (conn: ResolvedConnection | null) => {
  if (!conn) throw new Error("This engine needs a connection");
  return conn;
};

/** Engine id → adapter factory. A new engine is an adapter plus one entry here (open/closed). */
export function createSpeechEngineRegistry(): SpeechEngineRegistry {
  const openAIAudio = (info: SttEngineInfo): SttEngine => ({
    ...info,
    createSpeechToText: ({ conn, model }, deps) => {
      const c = needs(conn);
      return createOpenAICompatibleSpeechToText({ baseUrl: c.baseUrl, apiKey: c.apiKey, model, fetch: deps.fetch });
    },
  });
  const engines: Partial<Record<SttEngineId, SttEngine>> = {
    "workers-ai": {
      ...STT_ENGINES["workers-ai"],
      createSpeechToText: ({ model }, deps) => createWorkersAiSpeechToText({ ai: deps.ai, model }),
    },
    openai: openAIAudio(STT_ENGINES.openai),
    groq: openAIAudio(STT_ENGINES.groq),
  };
  const voices: Partial<Record<TtsEngineId, TtsEngine>> = {
    "workers-ai": {
      ...TTS_ENGINES["workers-ai"],
      createTextToSpeech: (_conn, deps) => createWorkersAiTextToSpeech({ ai: deps.ai }),
    },
    openai: {
      ...TTS_ENGINES.openai,
      createTextToSpeech: (conn, deps) => {
        const c = needs(conn);
        return createOpenAITextToSpeech({ baseUrl: c.baseUrl, apiKey: c.apiKey, fetch: deps.fetch });
      },
    },
    elevenlabs: {
      ...TTS_ENGINES.elevenlabs,
      createTextToSpeech: (conn, deps) => {
        const c = needs(conn);
        return createElevenLabsTextToSpeech({ baseUrl: c.baseUrl, apiKey: c.apiKey, fetch: deps.fetch });
      },
      createVoiceCatalog: (conn, deps) => {
        const c = needs(conn);
        return createElevenLabsVoices({ baseUrl: c.baseUrl, apiKey: c.apiKey, fetch: deps.fetch });
      },
    },
    groq: {
      ...TTS_ENGINES.groq,
      createTextToSpeech: (conn, deps) => {
        const c = needs(conn);
        return createGroqTextToSpeech({ baseUrl: c.baseUrl, apiKey: c.apiKey, fetch: deps.fetch });
      },
    },
  };
  return {
    stt: (id) => engines[id],
    listStt: () => Object.values(engines),
    tts: (id) => voices[id],
    listTts: () => Object.values(voices),
  };
}

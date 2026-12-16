import type { FetchLike } from "../../shared/llm/http/url";
import type { SpeechToText } from "../../shared/ports/speech";
import { STT_ENGINES, type SttEngineId, type SttEngineInfo } from "../../shared/speech/stt-engines";
import { createOpenAICompatibleSpeechToText } from "../adapters/openai-compatible/stt";
import { type AiLike, createWorkersAiSpeechToText } from "../adapters/workers-ai/stt";
import type { ResolvedConnection } from "../providers/registry";

export type SpeechDeps = { fetch: FetchLike; ai?: AiLike };

export interface SttEngine extends SttEngineInfo {
  /** `conn` is the opened connection for engines with a `provider`, otherwise null. */
  createSpeechToText(input: { conn: ResolvedConnection | null; model: string }, deps: SpeechDeps): SpeechToText;
}

export interface SpeechEngineRegistry {
  stt(id: SttEngineId): SttEngine | undefined;
  listStt(): SttEngine[];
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
  return {
    stt: (id) => engines[id],
    listStt: () => Object.values(engines),
  };
}

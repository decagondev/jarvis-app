import type { ModelCatalog, ModelInfo } from "../../../shared/ports/models";
import { asArray, getJson, num, str } from "../http/get-json";
import { type FetchLike, joinUrl } from "../http/test-request";

/** OpenAI's list mixes in embedding, audio and image models; this keeps chat models (a preset quirk). */
export const OPENAI_NON_CHAT =
  /(embed|whisper|tts|dall-e|moderation|transcribe|audio|realtime|image|search|babbage|davinci|codex-mini)/i;

/** Lists models from an OpenAI-style `GET /models` (`{ data: [{ id, context_window? }] }`). */
export function createOpenAICompatibleCatalog(opts: {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  exclude?: RegExp;
  fetch: FetchLike;
}): ModelCatalog {
  return {
    async list(signal) {
      const headers = new Headers(opts.extraHeaders);
      headers.set("accept", "application/json");
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      const body = (await getJson(opts.fetch, joinUrl(opts.baseUrl, "/models"), headers, signal)) as { data?: unknown };
      const models: ModelInfo[] = [];
      for (const m of asArray(body?.data)) {
        const id = str(m.id);
        if (!id || opts.exclude?.test(id)) continue;
        const contextWindow = num(m.context_window) ?? num(m.context_length);
        models.push({ id, label: str(m.name) ?? id, ...(contextWindow ? { contextWindow } : {}) });
      }
      return models;
    },
  };
}

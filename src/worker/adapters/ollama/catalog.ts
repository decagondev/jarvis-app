import type { ModelCatalog } from "../../../shared/ports/models";
import { asArray, getJson, str } from "../http/get-json";
import { type FetchLike, joinUrl } from "../http/test-request";

/** Ollama's native API lives beside its OpenAI-compatible `/v1`, so `/api/tags` is under the root. */
export const ollamaRoot = (baseUrl: string) => baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");

/** Lists locally pulled models from `GET /api/tags` (`{ models: [{ name }] }`). */
export function createOllamaCatalog(opts: { baseUrl: string; apiKey: string | null; fetch: FetchLike }): ModelCatalog {
  return {
    async list(signal) {
      const headers = new Headers({ accept: "application/json" });
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      const body = (await getJson(opts.fetch, joinUrl(ollamaRoot(opts.baseUrl), "/api/tags"), headers, signal)) as {
        models?: unknown;
      };
      return asArray(body?.models).flatMap((m) => {
        const id = str(m.name) ?? str(m.model);
        return id ? [{ id, label: id }] : [];
      });
    },
  };
}

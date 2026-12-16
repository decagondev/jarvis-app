import { asArray, getJson, num, str } from "../../../shared/llm/http/get-json";
import type { ModelCatalog, ModelInfo } from "../../../shared/ports/models";
import { type FetchLike, joinUrl } from "../http/test-request";

/** OpenRouter's `/models` carries context length, per-token prices, tool support and input modalities. */
export function createOpenRouterCatalog(opts: {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  fetch: FetchLike;
}): ModelCatalog {
  return {
    async list(signal) {
      const headers = new Headers(opts.extraHeaders);
      headers.set("accept", "application/json");
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      const body = (await getJson(opts.fetch, joinUrl(opts.baseUrl, "/models"), headers, signal)) as { data?: unknown };
      return asArray(body?.data).flatMap((m): ModelInfo[] => {
        const id = str(m.id);
        if (!id) return [];
        const pricing = (m.pricing ?? {}) as Record<string, unknown>;
        const input = Number(pricing.prompt);
        const output = Number(pricing.completion);
        const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
        const modalities = ((m.architecture ?? {}) as Record<string, unknown>).input_modalities;
        const contextWindow = num(m.context_length);
        return [
          {
            id,
            label: str(m.name) ?? id,
            ...(contextWindow ? { contextWindow } : {}),
            supportsTools: params.includes("tools"),
            supportsVision: Array.isArray(modalities) && modalities.includes("image"),
            ...(Number.isFinite(input) && Number.isFinite(output) && input >= 0 && output >= 0
              ? { pricing: { inputPerMTok: +(input * 1e6).toFixed(4), outputPerMTok: +(output * 1e6).toFixed(4) } }
              : {}),
          },
        ];
      });
    },
  };
}

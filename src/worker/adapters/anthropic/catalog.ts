import { asArray, getJson, str } from "../../../shared/llm/http/get-json";
import type { ModelCatalog } from "../../../shared/ports/models";
import { type FetchLike, joinUrl } from "../http/test-request";
import { ANTHROPIC_VERSION } from "./tester";

/** Lists Claude models (`GET /models?limit=1000`). Every current Claude model takes tools and images. */
export function createAnthropicCatalog(opts: {
  baseUrl: string;
  apiKey: string | null;
  fetch: FetchLike;
}): ModelCatalog {
  return {
    async list(signal) {
      const headers = new Headers({ accept: "application/json", "anthropic-version": ANTHROPIC_VERSION });
      if (opts.apiKey) headers.set("x-api-key", opts.apiKey);
      const body = (await getJson(opts.fetch, joinUrl(opts.baseUrl, "/models?limit=1000"), headers, signal)) as {
        data?: unknown;
      };
      return asArray(body?.data).flatMap((m) => {
        const id = str(m.id);
        return id ? [{ id, label: str(m.display_name) ?? id, supportsTools: true, supportsVision: true }] : [];
      });
    },
  };
}

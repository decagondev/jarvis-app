import { type FetchLike, joinUrl } from "../../shared/llm/http/url";
import { createOllamaCatalog, ollamaRoot } from "../../shared/llm/ollama/catalog";
import { createOpenAICompatibleCatalog } from "../../shared/llm/openai-compatible/catalog";
import { createOpenAICompatibleChatModel } from "../../shared/llm/openai-compatible/chat";
import type { ChatModel } from "../../shared/ports/chat";
import { CatalogError, type ModelCatalog } from "../../shared/ports/models";
import { PROVIDER_PRESETS } from "../../shared/providers/presets";
import type { ConnectionView } from "../../shared/validators/connections";

// Browser-direct connections (S12): the same shared adapters the Worker uses, called from the page so
// they can reach a server on this computer. No key: these connections never hold one.

export const pageFetch: FetchLike = (input, init) => fetch(input, init);

export const browserBaseUrl = (c: Pick<ConnectionView, "kind" | "baseUrl">) =>
  c.baseUrl ?? PROVIDER_PRESETS[c.kind].browserBaseUrl ?? PROVIDER_PRESETS[c.kind].defaultBaseUrl;

export function browserCatalog(c: ConnectionView, fetchImpl: FetchLike = pageFetch): ModelCatalog {
  const baseUrl = browserBaseUrl(c);
  return c.kind === "ollama"
    ? createOllamaCatalog({ baseUrl, apiKey: null, fetch: fetchImpl })
    : createOpenAICompatibleCatalog({ baseUrl, apiKey: null, fetch: fetchImpl });
}

export function browserChatModel(c: ConnectionView, fetchImpl: FetchLike = pageFetch): ChatModel {
  // Unknown custom servers may reject `stream_options`, as on the server path.
  return createOpenAICompatibleChatModel({
    baseUrl: browserBaseUrl(c),
    apiKey: null,
    includeUsage: c.kind !== "custom",
    fetch: fetchImpl,
  });
}

/** What to tell the user when the page cannot reach a local server (usually CORS or it is not running). */
export function unreachableHint(c: Pick<ConnectionView, "kind" | "baseUrl">) {
  const origin = typeof location === "undefined" ? "this site" : location.origin;
  const where = c.kind === "ollama" ? joinUrl(ollamaRoot(browserBaseUrl(c)), "") : browserBaseUrl(c);
  return c.kind === "ollama"
    ? `Check that Ollama is running at ${where} and was started with OLLAMA_ORIGINS=${origin}.`
    : `Check that the server at ${where} is running and allows ${origin} in its CORS settings.`;
}

export type Reachability = { ok: true; models: number; latencyMs: number } | { ok: false; message: string };

/** Whether this browser can reach the connection: lists its models, which needs CORS to be set up. */
export async function checkReachable(
  c: ConnectionView,
  signal: AbortSignal,
  fetchImpl: FetchLike = pageFetch,
): Promise<Reachability> {
  const started = performance.now();
  try {
    const models = await browserCatalog(c, fetchImpl).list(signal);
    return { ok: true, models: models.length, latencyMs: Math.round(performance.now() - started) };
  } catch (err) {
    const base =
      err instanceof CatalogError && err.kind !== "network" ? err.message : "Not reachable from this browser.";
    return { ok: false, message: `${base} ${unreachableHint(c)}` };
  }
}

import { type SearchResult, WebToolError } from "../../../shared/ports/web";
import type { FetchLike } from "../openai-compatible/tester";

export const BRAVE_SEARCH_URL = "https://api.search.brave.com/res/v1/web/search";

type BraveResponse = { web?: { results?: { title?: string; url?: string; description?: string }[] } };

const strip = (s: string) => s.replace(/<[^>]*>/g, "").slice(0, 300);

/**
 * Web search through Brave's Search API (S25), only when the owner sets `BRAVE_SEARCH_KEY`. The key stays in the
 * Worker and is never returned or logged.
 */
export function braveSearch(fetchImpl: FetchLike, key: string, url = BRAVE_SEARCH_URL) {
  return async function search(query: string, signal: AbortSignal): Promise<SearchResult[]> {
    let res: Response;
    try {
      res = await fetchImpl(`${url}?${new URLSearchParams({ q: query, count: "5" })}`, {
        method: "GET",
        signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        headers: { accept: "application/json", "x-subscription-token": key },
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new WebToolError("The search service couldn't be reached.");
    }
    if (res.status === 401 || res.status === 403)
      throw new WebToolError("The search service refused the server's key.");
    if (res.status === 429) throw new WebToolError("The search service's rate limit was reached. Try again shortly.");
    if (!res.ok) throw new WebToolError(`The search service answered ${res.status}.`);
    const body = (await res.json()) as BraveResponse;
    return (body.web?.results ?? [])
      .filter((r) => r.url && r.title)
      .slice(0, 5)
      .map((r) => ({ title: strip(r.title ?? ""), url: r.url ?? "", snippet: strip(r.description ?? "") }));
  };
}

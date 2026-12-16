import type { FetchLike } from "../../shared/llm/http/url";
import {
  type PageText,
  type SearchResult,
  type WeatherReport,
  type WebAccess,
  WebToolError,
} from "../../shared/ports/web";

/**
 * Web access for browser-direct turns' web tools (S25): every request goes through `/api/web/*`, so pages are
 * fetched by the Worker behind the SSRF guard, never by the page. A refusal comes back as a `WebToolError`.
 */
export function httpWebAccess(fetchImpl: FetchLike, opts: { search: boolean }): WebAccess {
  const post = async <T>(path: string, body: unknown, signal: AbortSignal): Promise<T> => {
    const res = await fetchImpl(`/api/web/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return (await res.json()) as T;
    const err = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new WebToolError(err?.message ?? `The web request failed (${res.status}).`);
  };
  return {
    fetchPage: (url, signal) => post<PageText>("fetch", { url }, signal),
    weather: (query, signal) => post<WeatherReport>("weather", query, signal),
    ...(opts.search
      ? {
          search: async (query: string, signal: AbortSignal) =>
            (await post<{ results: SearchResult[] }>("search", { query }, signal)).results,
        }
      : {}),
  };
}

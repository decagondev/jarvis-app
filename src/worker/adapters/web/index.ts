import type { WebAccess } from "../../../shared/ports/web";
import type { FetchLike } from "../openai-compatible/tester";
import { braveSearch } from "./brave-search";
import { openMeteo } from "./open-meteo";
import { fetchPublicPage } from "./page-fetch";

export type WebDeps = {
  fetch: FetchLike;
  /** Local development only: lets the page fetch reach localhost. */
  allowPrivate: boolean;
  /** Set to enable the web search tool. */
  searchKey?: string;
};

/** The Worker's web access (S25), built per request from the container. */
export function createWebAccess(deps: WebDeps): WebAccess {
  return {
    fetchPage: (url, signal) => fetchPublicPage(deps.fetch, url, { signal, allowPrivate: deps.allowPrivate }),
    weather: openMeteo(deps.fetch),
    ...(deps.searchKey ? { search: braveSearch(deps.fetch, deps.searchKey) } : {}),
  };
}

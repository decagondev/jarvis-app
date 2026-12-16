import { hc } from "hono/client";
// Type-only import: the client gets the API's types without bundling any Worker code.
import type { AppType } from "../../worker/index";

/** Builds the end-to-end typed API client. Tests pass their own base URL and fetch. */
export function createApiClient(baseUrl: string, fetchImpl?: typeof fetch) {
  return hc<AppType>(baseUrl, fetchImpl ? { fetch: fetchImpl } : undefined);
}

/** The app's API client, relative to the page's origin. */
export const api = createApiClient("/");

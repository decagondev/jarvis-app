import type { ConnectionTester } from "../../../shared/ports/connection-tester";
import { type FetchLike, joinUrl, runTestRequest } from "../http/test-request";

export type { FetchLike } from "../http/test-request";

/**
 * Tests an OpenAI-compatible connection with a cheap authenticated GET (no tokens spent). The path is a
 * preset quirk: `/models` for most, `/key` for OpenRouter, whose model list does not need a key.
 */
export function createOpenAICompatibleTester(opts: {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  testPath?: string;
  fetch: FetchLike;
}): ConnectionTester {
  return {
    test(signal) {
      // Headers (not a plain object) so names are case-insensitive: a custom "Authorization" header is
      // replaced by the stored key, never merged with it (BUG-013).
      const headers = new Headers(opts.extraHeaders);
      headers.set("accept", "application/json");
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      return runTestRequest(opts.fetch, joinUrl(opts.baseUrl, opts.testPath ?? "/models"), headers, signal);
    },
  };
}

import type { ConnectionTester } from "../../../shared/ports/connection-tester";
import { type FetchLike, joinUrl, runTestRequest } from "../http/test-request";

export const ANTHROPIC_VERSION = "2023-06-01";

/** Tests an Anthropic connection by listing models with `x-api-key` and the API version header. */
export function createAnthropicTester(opts: {
  baseUrl: string;
  apiKey: string | null;
  fetch: FetchLike;
}): ConnectionTester {
  return {
    test(signal) {
      const headers = new Headers({ accept: "application/json", "anthropic-version": ANTHROPIC_VERSION });
      if (opts.apiKey) headers.set("x-api-key", opts.apiKey);
      return runTestRequest(opts.fetch, joinUrl(opts.baseUrl, "/models"), headers, signal);
    },
  };
}

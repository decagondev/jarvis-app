import type { ConnectionTester, ConnectionTestResult } from "../../../shared/ports/connection-tester";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const TEST_TIMEOUT_MS = 10_000;

/** Classifies an HTTP answer to a test call. Shared by every tester so results mean the same thing. */
export function classifyTestResponse(res: Response, startedAt: number): ConnectionTestResult {
  if (res.ok) return { status: "ok", latencyMs: Math.max(0, Date.now() - startedAt) };
  if (res.status === 401 || res.status === 403) {
    return { status: "auth_error", message: "The provider rejected the API key." };
  }
  return {
    status: "upstream_error",
    httpStatus: res.status,
    message: `The provider answered with HTTP ${res.status}.`,
  };
}

/** Runs a test request with a timeout and turns failures into results; never echoes the key. */
export async function runTestRequest(
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(TEST_TIMEOUT_MS)]),
    });
    // Drain the body so the connection is released; its contents are not needed.
    await res.body?.cancel();
    return classifyTestResponse(res, startedAt);
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return {
      status: "network_error",
      message: timedOut ? "The provider did not answer in time." : "The provider could not be reached.",
    };
  }
}

/** Tests an OpenAI-compatible connection by listing models (cheap, authenticated, no tokens spent). */
export function createOpenAICompatibleTester(opts: {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  fetch: FetchLike;
}): ConnectionTester {
  return {
    test(signal) {
      const headers: Record<string, string> = { accept: "application/json", ...opts.extraHeaders };
      if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`;
      return runTestRequest(opts.fetch, `${opts.baseUrl.replace(/\/+$/, "")}/models`, headers, signal);
    },
  };
}

import type { ConnectionTestResult } from "../../../shared/ports/connection-tester";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const TEST_TIMEOUT_MS = 10_000;

/** Classifies an HTTP answer to a test call, so every tester's results mean the same thing. */
export function classifyTestResponse(res: Response, startedAt: number): ConnectionTestResult {
  if (res.ok) return { status: "ok", latencyMs: Math.max(0, Date.now() - startedAt) };
  if (res.status === 401 || res.status === 403) {
    return { status: "auth_error", message: "The provider rejected the API key." };
  }
  if (res.status >= 300 && res.status < 400) {
    return {
      status: "upstream_error",
      httpStatus: res.status,
      message: "The provider tried to redirect; redirects are not followed.",
    };
  }
  return {
    status: "upstream_error",
    httpStatus: res.status,
    message: `The provider answered with HTTP ${res.status}.`,
  };
}

/** Runs a test request with a timeout, never following redirects, and turns failures into results. */
export async function runTestRequest(
  fetchImpl: FetchLike,
  url: string,
  headers: HeadersInit,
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

export const joinUrl = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, "")}${path}`;

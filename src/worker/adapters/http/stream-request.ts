import { FRIENDLY_ERRORS, type ProviderError, providerErrorFromHttp } from "../../../shared/errors";
import type { FetchLike } from "./test-request";

/** Time allowed for the provider to start answering (headers). Streaming itself has no wall-clock cap. */
export const CONNECT_TIMEOUT_MS = 60_000;

export type StreamStart =
  { ok: true; body: ReadableStream<Uint8Array> } | { ok: false; error: ProviderError } | { ok: false; aborted: true };

/**
 * POSTs a streaming request. Ties the upstream fetch to `signal` (client abort cancels the provider
 * call, RISK-07), never follows redirects, and maps failures before any stream is read.
 */
export async function startStream(
  fetchImpl: FetchLike,
  url: string,
  headers: Headers,
  body: unknown,
  signal: AbortSignal,
): Promise<StreamStart> {
  const connect = AbortSignal.timeout(CONNECT_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.any([signal, connect]),
    });
  } catch {
    if (signal.aborted) return { ok: false, aborted: true };
    return { ok: false, error: { kind: "network", message: FRIENDLY_ERRORS.network } };
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    return { ok: false, error: providerErrorFromHttp(res.status, text) };
  }
  return { ok: true, body: res.body };
}

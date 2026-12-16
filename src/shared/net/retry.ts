import type { ProviderErrorKind } from "../errors";

/** Failures worth trying again after a pause: the provider is busy or flaky, not refusing the request. */
export const RETRY_KINDS: readonly ProviderErrorKind[] = ["rate_limit", "upstream", "network"];

export type RetryOptions = {
  /** Tries after the first. */
  retries?: number;
  baseMs?: number;
  maxMs?: number;
  signal?: AbortSignal;
  random?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

/** "Full jitter": a random wait up to the capped exponential step, so retries from many callers spread out. */
export const backoffMs = (attempt: number, baseMs: number, maxMs: number, random: () => number) =>
  Math.round(random() * Math.min(maxMs, baseMs * 2 ** attempt));

/**
 * Runs an idempotent call (S27), trying again with jittered exponential backoff while `retryable(error)` says
 * so: by default up to 2 more tries, waiting at most 250 ms then 500 ms. Stops at once when `signal` aborts.
 * Only for calls that are safe to repeat: speech, transcription, model lists. Never a chat turn mid-stream.
 */
export async function withRetry<T>(
  call: (attempt: number) => Promise<T>,
  retryable: (error: unknown) => boolean,
  opts: RetryOptions = {},
): Promise<T> {
  const { retries = 2, baseMs = 250, maxMs = 2_000, signal, random = Math.random, sleep = pause } = opts;
  for (let attempt = 0; ; attempt++) {
    try {
      return await call(attempt);
    } catch (error) {
      if (attempt >= retries || signal?.aborted || !retryable(error)) throw error;
      await sleep(backoffMs(attempt + 1, baseMs, maxMs, random), signal);
      if (signal?.aborted) throw error;
    }
  }
}

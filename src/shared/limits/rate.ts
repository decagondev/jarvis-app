// Per-user rate limits (S27): fixed one-minute windows per bucket. Generous for one person talking to Jarvis
// (spoken replies call text-to-speech once per sentence), tight enough that a leaked session or a runaway
// page can't run up a provider bill or hammer the Worker.

export const RATE_BUCKETS = ["chat", "stt", "tts", "web", "attachments"] as const;
export type RateBucket = (typeof RATE_BUCKETS)[number];

export const RATE_WINDOW_MS = 60_000;

/** Requests per user per minute. */
export const RATE_LIMITS: Record<RateBucket, number> = { chat: 30, stt: 30, tts: 240, web: 60, attachments: 20 };

export const windowStart = (now: number, windowMs = RATE_WINDOW_MS) => now - (now % windowMs);

export type RateDecision = { ok: true; remaining: number } | { ok: false; retryAfterSec: number };

/** Whether the `count`-th request in the window starting at `start` is allowed, and if not, for how long. */
export function decide(
  count: number,
  limit: number,
  start: number,
  now: number,
  windowMs = RATE_WINDOW_MS,
): RateDecision {
  if (count <= limit) return { ok: true, remaining: limit - count };
  return { ok: false, retryAfterSec: Math.max(1, Math.ceil((start + windowMs - now) / 1000)) };
}

export const rateLimitMessage = (retryAfterSec: number) =>
  `You're sending requests faster than Jarvis allows. Try again in ${retryAfterSec} second${retryAfterSec === 1 ? "" : "s"}.`;

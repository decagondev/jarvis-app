import { and, eq, lt, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { decide, RATE_LIMITS, type RateBucket, rateLimitMessage, windowStart } from "../../shared/limits/rate";
import { rateLimits } from "../db/schema";
import type { AuthedEnv, Db } from "../types";

/** Counts one request in the user's current window and returns the new count. Prunes the user's older windows. */
export async function hit(db: Db, userId: string, bucket: RateBucket, now = Date.now()) {
  const start = windowStart(now);
  const row = await db
    .insert(rateLimits)
    .values({ userId, bucket, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.userId, rateLimits.bucket, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count })
    .get();
  const count = row?.count ?? 1;
  if (count === 1) {
    await db
      .delete(rateLimits)
      .where(and(eq(rateLimits.userId, userId), eq(rateLimits.bucket, bucket), lt(rateLimits.windowStart, start)))
      .run();
  }
  return { count, start };
}

/**
 * Counts `n` items (attachments, S44) in the user's current window: null when allowed, else a 429 response.
 */
export async function limitItems(c: Context<AuthedEnv>, bucket: RateBucket, n: number): Promise<Response | null> {
  const now = Date.now();
  let last = { count: 0, start: windowStart(now) };
  for (let i = 0; i < n; i++) last = await hit(c.get("db"), c.get("user").id, bucket, now);
  const verdict = decide(last.count, RATE_LIMITS[bucket], last.start, now);
  if (verdict.ok) return null;
  c.header("retry-after", String(verdict.retryAfterSec));
  return c.json(
    {
      error: "rate_limited" as const,
      message: rateLimitMessage(verdict.retryAfterSec),
      retryAfter: verdict.retryAfterSec,
    },
    429,
  );
}

/**
 * Per-user rate limit for a route (S27): 429 with `Retry-After` once the user's requests in this minute pass
 * the bucket's limit. Runs after the auth guard, so the user is known.
 */
export function rateLimit(bucket: RateBucket): MiddlewareHandler<AuthedEnv> {
  return async (c, next) => {
    const now = Date.now();
    const { count, start } = await hit(c.get("db"), c.get("user").id, bucket, now);
    const verdict = decide(count, RATE_LIMITS[bucket], start, now);
    if (!verdict.ok) {
      c.header("retry-after", String(verdict.retryAfterSec));
      return c.json(
        {
          error: "rate_limited" as const,
          message: rateLimitMessage(verdict.retryAfterSec),
          retryAfter: verdict.retryAfterSec,
        },
        429,
      );
    }
    await next();
  };
}

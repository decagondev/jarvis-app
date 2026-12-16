import { describe, expect, it } from "vitest";
import { decide, RATE_LIMITS, rateLimitMessage, windowStart } from "./rate";

describe("rate limits (S27)", () => {
  it("windows start on the minute", () => {
    expect(windowStart(125_000)).toBe(120_000);
    expect(windowStart(120_000)).toBe(120_000);
  });

  it("allows up to the limit and then says how long to wait", () => {
    expect(decide(30, 30, 0, 10_000)).toEqual({ ok: true, remaining: 0 });
    expect(decide(31, 30, 0, 10_000)).toEqual({ ok: false, retryAfterSec: 50 });
    expect(decide(31, 30, 0, 59_999)).toEqual({ ok: false, retryAfterSec: 1 });
  });

  it("leaves room for a spoken reply per sentence", () => {
    expect(RATE_LIMITS.tts).toBeGreaterThan(RATE_LIMITS.chat * 4);
  });

  it("words the wait in seconds", () => {
    expect(rateLimitMessage(1)).toMatch(/in 1 second\.$/);
    expect(rateLimitMessage(12)).toMatch(/in 12 seconds\.$/);
  });
});

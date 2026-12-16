import { describe, expect, it, vi } from "vitest";
import { backoffMs, withRetry } from "./retry";

const noSleep = vi.fn(async () => {});
const always = () => true;

describe("withRetry (S27)", () => {
  it("returns the first success without waiting", async () => {
    const sleep = vi.fn(async () => {});
    expect(await withRetry(async () => 1, always, { sleep })).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("tries again up to `retries` more times, then throws the last error", async () => {
    const call = vi.fn(async (attempt: number) => {
      throw new Error(`fail ${attempt}`);
    });
    await expect(withRetry(call, always, { retries: 2, sleep: noSleep })).rejects.toThrow("fail 2");
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("recovers when a later try succeeds", async () => {
    let n = 0;
    const value = await withRetry(
      async () => {
        if (n++ < 2) throw new Error("busy");
        return "ok";
      },
      always,
      { sleep: noSleep },
    );
    expect(value).toBe("ok");
  });

  it("stops at once for an error that isn't worth retrying", async () => {
    const call = vi.fn(async () => {
      throw new Error("refused");
    });
    await expect(withRetry(call, () => false, { sleep: noSleep })).rejects.toThrow("refused");
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("waits a jittered, growing, capped time between tries", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
    };
    await expect(
      withRetry(
        async () => {
          throw new Error("x");
        },
        always,
        { retries: 3, baseMs: 100, maxMs: 300, random: () => 1, sleep },
      ),
    ).rejects.toThrow();
    expect(waits).toEqual([200, 300, 300]);
  });

  it("gives up when the signal aborts, before or during the wait", async () => {
    const before = new AbortController();
    before.abort();
    const call = vi.fn(async () => {
      throw new Error("x");
    });
    const idle = vi.fn(async () => {});
    await expect(withRetry(call, always, { signal: before.signal, sleep: idle })).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
    expect(idle).not.toHaveBeenCalled();

    const during = new AbortController();
    const again = vi.fn(async () => {
      throw new Error("y");
    });
    const sleep = async () => during.abort();
    await expect(withRetry(again, always, { signal: during.signal, sleep })).rejects.toThrow("y");
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when aborted with the default sleep", async () => {
    const ctl = new AbortController();
    const started = Date.now();
    const p = withRetry(
      async () => {
        throw new Error("z");
      },
      always,
      { signal: ctl.signal, baseMs: 10_000, maxMs: 10_000, random: () => 1 },
    );
    setTimeout(() => ctl.abort(), 20);
    await expect(p).rejects.toThrow("z");
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("backoffMs", () => {
  it("is between zero and the capped exponential step", () => {
    expect(backoffMs(1, 250, 2_000, () => 0)).toBe(0);
    expect(backoffMs(1, 250, 2_000, () => 0.5)).toBe(250);
    expect(backoffMs(4, 250, 2_000, () => 1)).toBe(2_000);
  });
});

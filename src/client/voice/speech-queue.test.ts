import { describe, expect, it, vi } from "vitest";
import type { SpeechClip, TextToSpeechEngine } from "./ports";
import { SpeechQueue } from "./speech-queue";

/** An engine whose clips the test finishes by hand, logging what happens in order. */
function manualEngine() {
  const log: string[] = [];
  const finish: Record<string, () => void> = {};
  const ready: Record<string, (clip: SpeechClip) => void> = {};
  const engine: TextToSpeechEngine = {
    id: "manual",
    label: "manual",
    isSupported: () => true,
    voices: async () => [],
    speak: vi.fn(),
    prepare: (text, _opts, signal) => {
      log.push(`prepare ${text}`);
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
        ready[text] = resolve;
      });
    },
  };
  const clip = (text: string): SpeechClip => ({
    play: (signal) =>
      new Promise((resolve) => {
        log.push(`play ${text}`);
        finish[text] = () => {
          log.push(`end ${text}`);
          resolve();
        };
        signal.addEventListener("abort", () => {
          log.push(`stop ${text}`);
          resolve();
        });
      }),
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { engine, log, tick, ready: (t: string) => ready[t](clip(t)), finish: (t: string) => finish[t]() };
}

describe("SpeechQueue (S17)", () => {
  it("gets the next sentences ready while one plays, and plays them in order", async () => {
    const m = manualEngine();
    const starts: string[] = [];
    const q = new SpeechQueue(m.engine, {}, { onStart: (i, t) => starts.push(`${i}:${t}`) }, 1);
    q.push("A");
    q.push("B");
    q.push("C");
    await m.tick();
    // A and one sentence ahead (B) are being prepared; C waits for its turn.
    expect(m.log).toEqual(["prepare A", "prepare B"]);
    m.ready("B");
    m.ready("A");
    await m.tick();
    expect(m.log).toEqual(["prepare A", "prepare B", "play A"]);
    m.finish("A");
    await m.tick();
    // Now B plays and C, one ahead of it, is being prepared.
    expect(m.log.slice(-2)).toEqual(["prepare C", "play B"]);
    m.ready("C");
    m.finish("B");
    q.end();
    await m.tick();
    m.finish("C");
    await q.done;
    expect(starts).toEqual(["0:A", "1:B", "2:C"]);
  });

  it("waits for sentences that haven't arrived yet, and ends after the last once told", async () => {
    const m = manualEngine();
    const onEnd = vi.fn();
    const q = new SpeechQueue(m.engine, {}, { onEnd });
    q.push("A");
    await m.tick();
    m.ready("A");
    await m.tick();
    m.finish("A");
    await m.tick();
    expect(onEnd).not.toHaveBeenCalled();
    q.push("B");
    await m.tick();
    m.ready("B");
    await m.tick();
    expect(m.log.at(-1)).toBe("play B");
    q.end();
    m.finish("B");
    await q.done;
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("cancel stops the sentence playing, drops the rest and reports no error", async () => {
    const m = manualEngine();
    const onError = vi.fn();
    const q = new SpeechQueue(m.engine, {}, { onError });
    q.push("A");
    q.push("B");
    await m.tick();
    m.ready("A");
    await m.tick();
    q.cancel();
    q.push("C");
    await q.done;
    expect(m.log).toContain("stop A");
    expect(m.log.some((l) => l.startsWith("play B") || l.includes("C"))).toBe(false);
    expect(onError).not.toHaveBeenCalled();
  });

  it("stops and reports when a sentence can't be prepared", async () => {
    const engine: TextToSpeechEngine = {
      id: "x",
      label: "x",
      isSupported: () => true,
      voices: async () => [],
      speak: vi.fn(),
      prepare: async () => {
        throw new Error("no voice");
      },
    };
    const onError = vi.fn();
    const q = new SpeechQueue(engine, {}, { onError });
    q.push("A");
    q.end();
    await q.done;
    expect(onError).toHaveBeenCalledWith(new Error("no voice"));
  });

  it("queues engines without prepare through speak, one sentence at a time", async () => {
    const said: string[] = [];
    const engine: TextToSpeechEngine = {
      id: "b",
      label: "b",
      isSupported: () => true,
      voices: async () => [],
      speak: vi.fn(async (text) => {
        said.push(text);
      }),
    };
    const q = new SpeechQueue(engine, { voice: "v" });
    for (const t of ["One.", "Two.", " "]) q.push(t);
    q.end();
    await q.done;
    expect(said).toEqual(["One.", "Two."]);
    expect(engine.speak).toHaveBeenCalledWith("One.", { voice: "v" }, expect.any(AbortSignal));
  });
});

describe("pauses between paragraphs (S42)", () => {
  it("waits after a sentence that asks for a pause, but not after the last one", async () => {
    vi.useFakeTimers();
    try {
      const m = manualEngine();
      const q = new SpeechQueue(m.engine, {});
      q.push("A", { pauseAfterMs: 300 });
      q.push("B", { pauseAfterMs: 300 });
      q.end();
      await vi.advanceTimersByTimeAsync(0);
      m.ready("A");
      m.ready("B");
      await vi.advanceTimersByTimeAsync(0);
      m.finish("A");
      await vi.advanceTimersByTimeAsync(299);
      expect(m.log).not.toContain("play B");
      await vi.advanceTimersByTimeAsync(1);
      expect(m.log).toContain("play B");
      m.finish("B");
      // No pause after the last sentence: the queue is done at once.
      let done = false;
      void q.done.then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelling during a pause stops at once", async () => {
    vi.useFakeTimers();
    try {
      const m = manualEngine();
      const q = new SpeechQueue(m.engine, {});
      q.push("A", { pauseAfterMs: 5000 });
      q.push("B");
      await vi.advanceTimersByTimeAsync(0);
      m.ready("A");
      await vi.advanceTimersByTimeAsync(0);
      m.finish("A");
      await vi.advanceTimersByTimeAsync(10);
      q.cancel();
      await vi.advanceTimersByTimeAsync(0);
      await q.done;
      expect(m.log).not.toContain("play B");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SpeechQueue fallback voice (S43)", () => {
  /** A server-like engine: sentences in `failing` can't be prepared. */
  const serverEngine = (failing: string[], log: string[]): TextToSpeechEngine => ({
    id: "server",
    label: "server",
    isSupported: () => true,
    voices: async () => [],
    speak: vi.fn(),
    prepare: async (text) => {
      log.push(`server prepare ${text}`);
      if (failing.includes(text)) throw new Error("server voice failed");
      return { play: async () => void log.push(`server play ${text}`) };
    },
  });
  const browserEngine = (log: string[]): TextToSpeechEngine => ({
    id: "browser",
    label: "browser",
    isSupported: () => true,
    voices: async () => [],
    speak: vi.fn(async (text: string) => void log.push(`browser say ${text}`)),
  });

  it("says so once and finishes the reply in the fallback voice, from the sentence that failed", async () => {
    const log: string[] = [];
    const onFallback = vi.fn();
    const onError = vi.fn();
    const q = new SpeechQueue(serverEngine(["B", "C"], log), {}, { onFallback, onError }, 0, {
      engine: browserEngine(log),
      notice: "Switching voice.",
    });
    for (const t of ["A", "B", "C"]) q.push(t);
    q.end();
    await q.done;
    expect(log.filter((l) => !l.includes("prepare"))).toEqual([
      "server play A",
      "browser say Switching voice.",
      "browser say B",
      "browser say C",
    ]);
    expect(log).not.toContain("server prepare C");
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports the error when the fallback voice fails too, or when there is none", async () => {
    const log: string[] = [];
    const broken = browserEngine(log);
    broken.speak = vi.fn(async (text: string) => {
      if (text === "B") throw new Error("browser failed");
    });
    const onError = vi.fn();
    const q = new SpeechQueue(serverEngine(["B"], log), {}, { onError }, 0, { engine: broken, notice: "Switching." });
    q.push("A");
    q.push("B");
    q.end();
    await q.done;
    expect(onError).toHaveBeenCalledTimes(1);

    const alone = vi.fn();
    const q2 = new SpeechQueue(serverEngine(["A"], []), {}, { onError: alone }, 0);
    q2.push("A");
    q2.end();
    await q2.done;
    expect(alone).toHaveBeenCalledTimes(1);
  });

  it("doesn't switch voices when the reading is cancelled", async () => {
    const m = manualEngine();
    const log: string[] = [];
    const onFallback = vi.fn();
    const q = new SpeechQueue(m.engine, {}, { onFallback }, 0, { engine: browserEngine(log), notice: "x" });
    q.push("A");
    await m.tick();
    q.cancel();
    await q.done;
    expect(onFallback).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });
});

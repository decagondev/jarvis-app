import { afterEach, describe, expect, it, vi } from "vitest";
import { EARCON_NOTES, playEarcon, resetEarcon } from "./earcon";

afterEach(resetEarcon);

function fakeContext() {
  const oscillators: {
    frequency: { value: number };
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }[] = [];
  const ctx = {
    currentTime: 1,
    destination: {},
    resume: vi.fn(async () => {}),
    createOscillator: () => {
      const o = { type: "", frequency: { value: 0 }, connect: (g: unknown) => g, start: vi.fn(), stop: vi.fn() };
      oscillators.push(o);
      return o;
    },
    createGain: () => {
      const g = {
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: () => ctx.destination,
      };
      return g;
    },
  };
  return { ctx: ctx as unknown as AudioContext, oscillators };
}

describe("earcon (S21)", () => {
  it("plays two short rising tones, reusing one audio context", () => {
    const f = fakeContext();
    const make = vi.fn(() => f.ctx);
    playEarcon(make);
    playEarcon(make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(f.oscillators.map((o) => o.frequency.value)).toEqual([...EARCON_NOTES, ...EARCON_NOTES]);
    const [first] = f.oscillators;
    expect(first.stop.mock.calls[0][0] - first.start.mock.calls[0][0]).toBeLessThan(0.25);
  });

  it("does nothing without Web Audio, and never throws", () => {
    expect(() => playEarcon(() => null)).not.toThrow();
    const broken = {
      resume: async () => {},
      createOscillator: () => {
        throw new Error("x");
      },
    } as unknown as AudioContext;
    expect(() => playEarcon(() => broken)).not.toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { ENERGY_VAD_START, type EnergyVadOptions, type EnergyVadState, energyVad } from "./energy-vad";

const OPTS: EnergyVadOptions = { threshold: 0.1, silenceMs: 500, minSpeechMs: 100 };

/** Feeds [level, durationMs] segments at 20 ms frames; returns each event with its time. */
function feed(segments: [number, number][], opts = OPTS, start: EnergyVadState = ENERGY_VAD_START) {
  let state = start;
  let t = 0;
  const events: string[] = [];
  for (const [level, ms] of segments) {
    for (let end = t + ms; t < end; t += 20) {
      const step = energyVad(state, level, t, opts);
      state = step.state;
      if (step.event) events.push(`${step.event}@${t}`);
    }
  }
  return { events, state };
}

describe("energy voice activity (S19)", () => {
  it("speech starts after minSpeechMs of loudness and ends after silenceMs of quiet", () => {
    expect(
      feed([
        [0.01, 200],
        [0.5, 1000],
        [0.01, 1000],
      ]).events,
    ).toEqual(["start@300", "end@1700"]);
  });

  it("ignores a click shorter than minSpeechMs", () => {
    expect(
      feed([
        [0.01, 200],
        [0.6, 60],
        [0.01, 500],
      ]).events,
    ).toEqual([]);
  });

  it("a short pause inside speech doesn't end it", () => {
    expect(
      feed([
        [0.5, 400],
        [0.01, 300],
        [0.5, 400],
        [0.01, 600],
      ]).events,
    ).toEqual(["start@100", "end@1600"]);
  });

  it("the threshold rises with a noisy room, so steady noise isn't speech but talking over it is", () => {
    const noisy = feed([[0.08, 3000]]);
    expect(noisy.events).toEqual([]);
    expect(noisy.state.floor).toBeGreaterThan(0.07);
    // 0.15 would count as speech in a quiet room, but not over a 0.08 floor (threshold 0.2).
    expect(feed([[0.15, 500]], OPTS, noisy.state).events).toEqual([]);
    expect(feed([[0.4, 500]], OPTS, noisy.state).events.length).toBe(1);
  });

  it("a longer silence setting waits longer", () => {
    expect(
      feed(
        [
          [0.5, 300],
          [0.01, 2000],
        ],
        { ...OPTS, silenceMs: 1500 },
      ).events,
    ).toEqual(["start@100", "end@1800"]);
  });
});

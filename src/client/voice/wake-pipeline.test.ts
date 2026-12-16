import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { describe, expect, it, vi } from "vitest";
import { loadWakeModels } from "./engines/wake-models";
import { CHUNK, thresholdFor, WAKE_COOLDOWN_CHUNKS, type WakeModels, WakeWordPipeline } from "./wake-pipeline";

/** Fake models: chunk n gives 8 mel frames of value n; a feature is its window's last frame; scores are scripted. */
function fakeModels(scores: (n: number) => number = () => 0) {
  let n = 0;
  const melInputs: Float32Array[] = [];
  const embedInputs: Float32Array[] = [];
  const scoreInputs: Float32Array[] = [];
  const models: WakeModels = {
    mel: vi.fn(async (audio) => {
      melInputs.push(audio.slice());
      n++;
      return new Float32Array(8 * 32).fill(n);
    }),
    embed: vi.fn(async (frames) => {
      embedInputs.push(frames.slice());
      return new Float32Array(96).fill(frames[frames.length - 1]);
    }),
    score: vi.fn(async (features) => {
      scoreInputs.push(features.slice());
      return scores(features[features.length - 1]);
    }),
  };
  return { models, melInputs, embedInputs, scoreInputs };
}

describe("WakeWordPipeline (S21)", () => {
  it("feeds the melspectrogram each 80 ms chunk with the 30 ms before it, scaled like 16-bit audio", async () => {
    const f = fakeModels();
    const p = new WakeWordPipeline(f.models, 0.5);
    await p.push(new Float32Array(CHUNK * 2).fill(0.5));
    expect(f.melInputs).toHaveLength(2);
    expect(f.melInputs[0]).toHaveLength(480 + CHUNK);
    expect(f.melInputs[0][0]).toBe(0); // nothing before the first chunk
    expect(f.melInputs[0][480]).toBeCloseTo(0.5 * 32767);
    expect(f.melInputs[1][0]).toBeCloseTo(0.5 * 32767); // the second chunk starts with the end of the first
  });

  it("keeps audio across pushes until a whole chunk has arrived", async () => {
    const f = fakeModels();
    const p = new WakeWordPipeline(f.models, 0.5);
    await p.push(new Float32Array(1000));
    expect(f.models.mel).not.toHaveBeenCalled();
    await p.push(new Float32Array(300));
    expect(f.models.mel).toHaveBeenCalledTimes(1);
  });

  it("embeds the latest 76 mel frames and scores the latest 16 features, from the 16th chunk", async () => {
    const f = fakeModels();
    const p = new WakeWordPipeline(f.models, 0.5);
    const first = await p.push(new Float32Array(CHUNK * 15));
    expect(first.scores).toEqual([]);
    const next = await p.push(new Float32Array(CHUNK));
    expect(next.scores).toHaveLength(1);
    const window = f.embedInputs[0];
    expect(window).toHaveLength(76 * 32);
    expect(window[0]).toBe(1); // the starting window of ones
    expect(window[window.length - 1]).toBe(1); // chunk 1's frames
    expect(f.embedInputs[15][window.length - 1]).toBe(16);
    const features = f.scoreInputs[0];
    expect(features).toHaveLength(16 * 96);
    expect([features[0], features[features.length - 1]]).toEqual([1, 16]);
  });

  it("fires once at the threshold, then ignores scores for the cooldown", async () => {
    const f = fakeModels((n) => (n >= 20 ? 0.9 : 0.1));
    const p = new WakeWordPipeline(f.models, 0.5);
    const results = [];
    for (let i = 0; i < 20 + WAKE_COOLDOWN_CHUNKS + 2; i++) results.push(await p.push(new Float32Array(CHUNK)));
    const fired = results.flatMap((r, i) => (r.woke ? [i + 1] : []));
    expect(fired).toEqual([20, 20 + WAKE_COOLDOWN_CHUNKS + 1]);
    p.setThreshold(0.95);
    expect((await p.push(new Float32Array(CHUNK * 30))).woke).toBe(false);
  });

  it("maps sensitivity to a threshold within safe bounds", () => {
    expect(thresholdFor(0.5)).toBe(0.5);
    expect(thresholdFor(0.8)).toBeCloseTo(0.2);
    expect(thresholdFor(1)).toBe(0.1);
    expect(thresholdFor(0)).toBe(0.9);
  });
});

/** 16-bit mono WAV at 16 kHz → samples, with two seconds of silence either side. */
function wav(name: string) {
  const buf = readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url));
  const pcm = new Int16Array(
    buf.buffer.slice(buf.byteOffset + 44, buf.byteOffset + buf.length - ((buf.length - 44) % 2)),
  );
  const audio = new Float32Array(32_000 * 2 + pcm.length);
  audio.set(
    Array.from(pcm, (v) => v / 32768),
    32_000,
  );
  return audio;
}

describe("the real hey_jarvis model (S21)", () => {
  it("wakes once for “Hey Jarvis” and not for other speech", async () => {
    ort.env.wasm.numThreads = 1;
    const models = await loadWakeModels(ort, async (file) =>
      readFileSync(new URL(`../../../public/wake/v0.5.1/${file}`, import.meta.url)),
    );
    const run = async (name: string) => {
      const p = new WakeWordPipeline(models, thresholdFor(0.5));
      const audio = wav(name);
      let wakes = 0;
      let max = 0;
      for (let i = 0; i < audio.length; i += 512) {
        const r = await p.push(audio.subarray(i, i + 512));
        if (r.woke) wakes++;
        max = Math.max(max, ...r.scores);
      }
      return { wakes, max };
    };
    const yes = await run("hey-jarvis.wav");
    expect(yes.wakes).toBe(1);
    expect(yes.max).toBeGreaterThan(0.9);
    const no = await run("other-speech.wav");
    expect(no.wakes).toBe(0);
    expect(no.max).toBeLessThan(0.1);
  }, 60_000);
});

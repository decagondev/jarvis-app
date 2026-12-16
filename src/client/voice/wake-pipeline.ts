// openWakeWord's streaming pipeline (S21), runtime-neutral so it runs in a Web Worker and in tests. Audio at
// 16 kHz goes in 80 ms at a time; three small models turn it into a wake word score:
//   1. melspectrogram: the chunk plus the 30 ms before it → 8 frames of 32 mel bands;
//   2. embedding: the last 76 frames (~0.8 s) → one 96-number feature per chunk;
//   3. the wake word model: the last 16 features (~1.3 s) → a score from 0 to 1.
// The models are injected, so this file holds only the buffering and windowing.

export const SAMPLE_RATE = 16_000;
/** 80 ms of audio: one step of the pipeline. */
export const CHUNK = 1280;
const CONTEXT = 480; // the melspectrogram needs 3 hops of audio before each chunk
const MEL_BANDS = 32;
const MEL_WINDOW = 76;
const FEATURE = 96;
const FEATURES = 16;
/** After a wake, scores are ignored this long, so one "Hey Jarvis" fires once. */
export const WAKE_COOLDOWN_CHUNKS = 25; // 2 s

export interface WakeModels {
  /** Audio (16 kHz, scaled like 16-bit samples) → mel frames, `frames × 32`, already transformed. */
  mel(audio: Float32Array): Promise<Float32Array>;
  /** `76 × 32` mel frames → a 96-number feature. */
  embed(frames: Float32Array): Promise<Float32Array>;
  /** `16 × 96` features → the wake word's score, 0–1. */
  score(features: Float32Array): Promise<number>;
}

/** openWakeWord's transform of the melspectrogram model's output. */
export const melTransform = (x: number) => x / 10 + 2;

export class WakeWordPipeline {
  private pending = new Float32Array(0);
  private context = new Float32Array(CONTEXT);
  // As openWakeWord starts: a window of ones, so the first chunk already gives a feature.
  private mel: Float32Array = new Float32Array(MEL_WINDOW * MEL_BANDS).fill(1);
  private features: Float32Array[] = [];
  private cooldown = 0;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly models: WakeModels,
    /** Score at or above which the wake word fires (0–1). */
    private threshold: number,
  ) {}

  setThreshold(threshold: number) {
    this.threshold = threshold;
  }

  /**
   * Adds audio (16 kHz, −1…1). Resolves with the scores of the chunks it completed, and whether the wake word
   * fired. Calls are processed in order.
   */
  push(samples: Float32Array): Promise<{ scores: number[]; woke: boolean }> {
    const run = this.busy.then(() => this.process(samples));
    this.busy = run.catch(() => {});
    return run;
  }

  private async process(samples: Float32Array) {
    const joined = new Float32Array(this.pending.length + samples.length);
    joined.set(this.pending);
    joined.set(samples, this.pending.length);
    const scores: number[] = [];
    let woke = false;
    let at = 0;
    for (; at + CHUNK <= joined.length; at += CHUNK) {
      const score = await this.step(joined.subarray(at, at + CHUNK));
      if (score === null) continue;
      scores.push(score);
      if (this.cooldown > 0) this.cooldown--;
      else if (score >= this.threshold) {
        woke = true;
        this.cooldown = WAKE_COOLDOWN_CHUNKS;
      }
    }
    this.pending = joined.slice(at);
    return { scores, woke };
  }

  /** One 80 ms chunk; null until enough features have built up for a score. */
  private async step(chunk: Float32Array): Promise<number | null> {
    const audio = new Float32Array(CONTEXT + CHUNK);
    audio.set(this.context);
    for (let i = 0; i < CHUNK; i++) audio[CONTEXT + i] = chunk[i] * 32767;
    this.context = audio.slice(CHUNK);
    const frames = await this.models.mel(audio);
    const mel = new Float32Array(MEL_WINDOW * MEL_BANDS);
    const keep = Math.max(0, MEL_WINDOW * MEL_BANDS - frames.length);
    mel.set(this.mel.subarray(this.mel.length - keep));
    mel.set(frames.subarray(Math.max(0, frames.length - MEL_WINDOW * MEL_BANDS)), keep);
    this.mel = mel;
    this.features.push(await this.models.embed(mel));
    if (this.features.length > FEATURES) this.features.shift();
    if (this.features.length < FEATURES) return null;
    const window = new Float32Array(FEATURES * FEATURE);
    this.features.forEach((f, i) => {
      window.set(f, i * FEATURE);
    });
    return this.models.score(window);
  }
}

/** The settings' sensitivity (0.1–0.9) as a score threshold: more sensitive, lower threshold. */
export const thresholdFor = (sensitivity: number) => Math.min(0.9, Math.max(0.1, 1 - sensitivity));

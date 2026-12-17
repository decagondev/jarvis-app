// Plays sentences one after another as they arrive, getting the next ones ready while the current one plays
// (S17). Engine-neutral: engines with `prepare` fetch and decode ahead; others are queued through `speak`.
import type { SpeakOptions, SpeechClip, TextToSpeechEngine } from "./ports";

export interface SpeechQueueEvents {
  /** A sentence starts playing. */
  onStart?(index: number, text: string): void;
  /** Speaking failed; the queue stops. Not called after `cancel`. */
  onError?(error: unknown): void;
  /** The engine failed and the fallback voice takes over the rest (S43). Called at most once. */
  onFallback?(error: unknown): void;
  /** The queue has finished, failed or been cancelled. Called once. */
  onEnd?(): void;
}

/** A voice to finish in if the engine fails part-way, and what it says first. */
export type SpeechFallback = { engine: TextToSpeechEngine; notice: string };

export class SpeechQueue {
  private readonly items: { text: string; pauseAfterMs: number; clip?: Promise<SpeechClip> }[] = [];
  private readonly controller = new AbortController();
  private ended = false;
  private next = 0;
  private wake: (() => void) | null = null;
  /** Settles when the queue has finished, failed or been cancelled. */
  readonly done: Promise<void>;

  constructor(
    private engine: TextToSpeechEngine,
    private opts: SpeakOptions,
    private readonly events: SpeechQueueEvents = {},
    /** How many sentences after the current one are got ready ahead of time. */
    private readonly lookahead = 2,
    private fallback?: SpeechFallback,
  ) {
    this.done = this.run();
  }

  get cancelled() {
    return this.controller.signal.aborted;
  }

  /** Adds a sentence to say after the ones already queued, with a short pause after it if asked (S42). */
  push(text: string, opts: { pauseAfterMs?: number } = {}) {
    if (this.cancelled || this.ended || !text.trim()) return;
    this.items.push({ text, pauseAfterMs: opts.pauseAfterMs ?? 0 });
    this.prefetch();
    this.wake?.();
  }

  /** No more sentences are coming; the queue finishes once the last one has played. */
  end() {
    this.ended = true;
    this.wake?.();
  }

  /** Stops speaking at once and drops everything queued. */
  cancel() {
    this.controller.abort();
    this.wake?.();
  }

  private clip(i: number): Promise<SpeechClip> {
    const item = this.items[i];
    if (!item.clip) {
      const { engine, opts } = this;
      const signal = this.controller.signal;
      item.clip = engine.prepare
        ? engine.prepare(item.text, opts, signal)
        : Promise.resolve({ play: (s: AbortSignal) => engine.speak(item.text, opts, s) });
      // A failure is reported when the clip's turn comes.
      item.clip.catch(() => {});
    }
    return item.clip;
  }

  private sleep(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private prefetch() {
    const last = Math.min(this.items.length - 1, this.next + this.lookahead);
    for (let i = this.next; i <= last; i++) this.clip(i);
  }

  /**
   * Finishes in the fallback voice, from the sentence that failed: says so once, and drops what the failed
   * engine had got ready. The server has already retried a busy provider (S27) before failing here.
   */
  private async switchVoice(error: unknown, signal: AbortSignal) {
    const fallback = this.fallback as SpeechFallback;
    this.fallback = undefined;
    this.engine = fallback.engine;
    // The failed engine's voice means nothing to the fallback, which picks its own best voice for the language.
    this.opts = { ...this.opts, voice: undefined };
    for (let i = this.next; i < this.items.length; i++) this.items[i].clip = undefined;
    this.events.onFallback?.(error);
    await fallback.engine.speak(fallback.notice, this.opts, signal).catch(() => {});
  }

  private async run(): Promise<void> {
    const signal = this.controller.signal;
    try {
      for (;;) {
        if (signal.aborted) return;
        if (this.next >= this.items.length) {
          if (this.ended) return;
          await new Promise<void>((resolve) => {
            this.wake = resolve;
          });
          this.wake = null;
          continue;
        }
        this.prefetch();
        try {
          const clip = await this.clip(this.next);
          if (signal.aborted) return;
          this.events.onStart?.(this.next, this.items[this.next].text);
          await clip.play(signal);
        } catch (error) {
          if (signal.aborted || !this.fallback) throw error;
          await this.switchVoice(error, signal);
          continue;
        }
        const pause = this.items[this.next].pauseAfterMs;
        this.next++;
        // A pause between paragraphs, unless that was the last sentence.
        if (pause > 0 && !(this.ended && this.next >= this.items.length)) await this.sleep(pause, signal);
      }
    } catch (error) {
      if (!signal.aborted) this.events.onError?.(error);
    } finally {
      this.events.onEnd?.();
    }
  }
}

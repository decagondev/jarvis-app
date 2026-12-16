// Plays sentences one after another as they arrive, getting the next ones ready while the current one plays
// (S17). Engine-neutral: engines with `prepare` fetch and decode ahead; others are queued through `speak`.
import type { SpeakOptions, SpeechClip, TextToSpeechEngine } from "./ports";

export interface SpeechQueueEvents {
  /** A sentence starts playing. */
  onStart?(index: number, text: string): void;
  /** Speaking failed; the queue stops. Not called after `cancel`. */
  onError?(error: unknown): void;
  /** The queue has finished, failed or been cancelled. Called once. */
  onEnd?(): void;
}

export class SpeechQueue {
  private readonly items: { text: string; clip?: Promise<SpeechClip> }[] = [];
  private readonly controller = new AbortController();
  private ended = false;
  private next = 0;
  private wake: (() => void) | null = null;
  /** Settles when the queue has finished, failed or been cancelled. */
  readonly done: Promise<void>;

  constructor(
    private readonly engine: TextToSpeechEngine,
    private readonly opts: SpeakOptions,
    private readonly events: SpeechQueueEvents = {},
    /** How many sentences after the current one are got ready ahead of time. */
    private readonly lookahead = 2,
  ) {
    this.done = this.run();
  }

  get cancelled() {
    return this.controller.signal.aborted;
  }

  /** Adds a sentence to say after the ones already queued. */
  push(text: string) {
    if (this.cancelled || this.ended || !text.trim()) return;
    this.items.push({ text });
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

  private prefetch() {
    const last = Math.min(this.items.length - 1, this.next + this.lookahead);
    for (let i = this.next; i <= last; i++) this.clip(i);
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
        const clip = await this.clip(this.next);
        if (signal.aborted) return;
        this.events.onStart?.(this.next, this.items[this.next].text);
        await clip.play(signal);
        this.next++;
      }
    } catch (error) {
      if (!signal.aborted) this.events.onError?.(error);
    } finally {
      this.events.onEnd?.();
    }
  }
}

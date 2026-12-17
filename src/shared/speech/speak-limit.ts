// How much of a reply is said aloud on its own (S42): the first paragraph, about 30 seconds, or everything.
// The rest stays on screen, and "keep going" carries on.

export const SPEAK_LIMITS = ["paragraph", "30s", "all"] as const;
export type SpeakLimit = (typeof SPEAK_LIMITS)[number];
export const DEFAULT_SPEAK_LIMIT: SpeakLimit = "30s";
export const SPEAK_LIMIT_LABELS: Record<SpeakLimit, string> = {
  paragraph: "The first paragraph",
  "30s": "About 30 seconds",
  all: "Everything",
};

/** Words a minute at normal speed, a comfortable pace for a voice assistant. */
const WORDS_PER_MINUTE = 160;
const SECONDS = 30;
/** A paragraph shorter than this (a heading, "Sure.") doesn't count as the first paragraph. */
const MIN_PARAGRAPH_WORDS = 8;

export const CUT_CUE = "The rest is on screen.";

const count = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Decides, sentence by sentence, whether a reply is still within its speaking limit. */
export class SpeakingBudget {
  private words = 0;
  private done = false;

  constructor(
    private readonly limit: SpeakLimit,
    private readonly rate: number,
  ) {}

  /** True to say this sentence; false once the limit has been reached (and for every sentence after). */
  accept(span: { text: string; lineEnd?: boolean }): boolean {
    if (this.limit === "all") return true;
    if (this.done) return false;
    if (this.limit === "30s" && (this.words / (WORDS_PER_MINUTE * this.rate)) * 60 >= SECONDS) {
      this.done = true;
      return false;
    }
    this.words += count(span.text);
    if (this.limit === "paragraph" && span.lineEnd && this.words >= MIN_PARAGRAPH_WORDS) this.done = true;
    return true;
  }
}

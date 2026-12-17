// Turns a reply's Markdown, arriving a few characters at a time, into speakable sentences as soon as each
// one is complete, so speech can start long before the reply has finished. Pure and runtime-neutral.
import { toSpeakable } from "./speakable";

const CODE_NOTE = "The code is on screen.";
/** Words that end with a full stop without ending the sentence. */
const ABBREVIATIONS = new Set(
  "mr mrs ms dr prof sr jr st vs etc e.g i.e eg ie inc ltd co approx no fig cf al est dept mt ft".split(" "),
);
/** A sentence with no boundary in sight is split at a comma or space once it grows this long. */
const MAX_PENDING = 320;

const FENCE_OPEN = /(^|\n)[ \t]{0,3}(```|~~~)/;

/** A sentence to speak and where it ends in the reply's Markdown (S20: what was said before an interruption). */
export interface SpokenSpan {
  text: string;
  /** Characters of the reply (line endings counted as one) up to the end of this sentence. */
  end: number;
}

export class SentenceChunker {
  private buf = "";
  private fence: string | null = null;
  /** Characters of the reply already taken out of `buf`. */
  private consumed = 0;

  /** Adds the next piece of the reply; returns the sentences it completed, ready to speak. */
  push(delta: string): string[] {
    return this.pushSpans(delta).map((s) => s.text);
  }

  /** The reply has ended: returns whatever is left. */
  flush(): string[] {
    return this.flushSpans().map((s) => s.text);
  }

  /** Like push, with where each sentence ends in the reply. */
  pushSpans(delta: string): SpokenSpan[] {
    this.buf += delta.replace(/\r\n?/g, "\n");
    return this.drain(false);
  }

  /** Like flush, with where each sentence ends in the reply. */
  flushSpans(): SpokenSpan[] {
    const out = this.drain(true);
    const end = this.consumed + this.buf.length;
    if (this.fence) out.push({ text: CODE_NOTE, end });
    else for (const text of speakable(this.buf)) out.push({ text, end });
    this.consumed = end;
    this.buf = "";
    this.fence = null;
    return out;
  }

  /** Takes `n` characters off the front of the buffer, returning them. */
  private take(n: number): string {
    const head = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    this.consumed += n;
    return head;
  }

  private emit(out: SpokenSpan[], markdown: string) {
    for (const text of speakable(markdown)) out.push({ text, end: this.consumed });
  }

  private drain(final: boolean): SpokenSpan[] {
    const out: SpokenSpan[] = [];
    for (;;) {
      if (this.fence) {
        // Inside a code block: wait for its closing fence, then say one short note for the whole block.
        const firstLine = this.buf.indexOf("\n");
        if (firstLine < 0) break;
        const close = new RegExp(`\\n[ \\t]{0,3}${this.fence === "```" ? "```" : "~~~"}[^\\n]*(\\n|$)`).exec(
          this.buf.slice(firstLine),
        );
        if (!close || (!close[1] && !final)) break;
        this.take(firstLine + close.index + close[0].length);
        out.push({ text: CODE_NOTE, end: this.consumed });
        this.fence = null;
        continue;
      }
      const fence = FENCE_OPEN.exec(this.buf);
      const fenceAt = fence ? fence.index + fence[1].length : -1;
      const end = boundary(fenceAt >= 0 ? this.buf.slice(0, fenceAt) : this.buf);
      if (end > 0) {
        this.emit(out, this.take(end));
        continue;
      }
      if (fence) {
        this.emit(out, this.take(fenceAt));
        this.fence = fence[2];
        continue;
      }
      if (!final && this.buf.length > MAX_PENDING) {
        const cut = Math.max(this.buf.lastIndexOf(", ", MAX_PENDING), this.buf.lastIndexOf(" ", MAX_PENDING));
        if (cut > 0) {
          this.emit(out, this.take(cut + 1));
          continue;
        }
      }
      break;
    }
    return out;
  }
}

const speakable = (markdown: string) => {
  const text = toSpeakable(markdown);
  return text ? [text] : [];
};

/**
 * Where the first complete sentence in `text` ends (just after the whitespace that follows it), or 0 when
 * none is complete yet. A line break ends a sentence too: list items, headings and table rows are phrases.
 */
export function boundary(text: string): number {
  let ticks = 0;
  let brackets = 0;
  let url = false;
  let math: "$$" | "\\]" | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    // Inside display maths (S39), `$$ ... $$` or `\[ ... \]`: never end a sentence there.
    if (math) {
      if (text.startsWith(math, i)) {
        i += math.length - 1;
        math = null;
      }
      continue;
    }
    if (ticks % 2 === 0 && (text.startsWith("$$", i) || text.startsWith("\\[", i))) {
      math = text[i] === "$" ? "$$" : "\\]";
      i++;
      continue;
    }
    if (ch === "`") ticks++;
    if (ticks % 2 === 1) continue; // inside inline code
    // Inside a link's text or address: the Markdown must stay whole for toSpeakable.
    if (url) {
      if (ch === ")") url = false;
      continue;
    }
    if (ch === "[") brackets++;
    else if (ch === "]" && brackets > 0) {
      brackets--;
      if (text[i + 1] === "(") url = true;
    }
    if (brackets > 0) continue;
    if (ch === "\n") {
      if (text.slice(0, i).trim()) return i + 1;
      continue;
    }
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") continue;
    // Closing quotes, brackets and emphasis belong to the sentence they end.
    let j = i + 1;
    while (j < text.length && /["'”’)\]*_]/.test(text[j])) j++;
    if (j >= text.length || !/\s/.test(text[j])) continue; // not known to be the end yet (or "3.14")
    if (ch === "." && !endsSentence(text, i)) continue;
    return j + 1;
  }
  return 0;
}

function endsSentence(text: string, dot: number): boolean {
  const word = /([\p{L}\p{N}.]+)$/u.exec(text.slice(0, dot))?.[1] ?? "";
  if (!word) return true;
  if (ABBREVIATIONS.has(word.toLowerCase())) return false;
  if (/^\p{L}$/u.test(word)) return false; // an initial, as in "J. R. R. Tolkien"
  if (/^\d+$/.test(word)) {
    // "1. " at the start of a line is a list marker, not the end of a sentence.
    const lineStart = text.lastIndexOf("\n", dot - 1) + 1;
    if (!text.slice(lineStart, dot - word.length).trim()) return false;
  }
  return true;
}

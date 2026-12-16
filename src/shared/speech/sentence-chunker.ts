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

export class SentenceChunker {
  private buf = "";
  private fence: string | null = null;

  /** Adds the next piece of the reply; returns the sentences it completed, ready to speak. */
  push(delta: string): string[] {
    this.buf += delta.replace(/\r\n?/g, "\n");
    return this.drain(false);
  }

  /** The reply has ended: returns whatever is left. */
  flush(): string[] {
    const out = this.drain(true);
    if (this.fence) out.push(CODE_NOTE);
    else out.push(...speakable(this.buf));
    this.buf = "";
    this.fence = null;
    return out;
  }

  private drain(final: boolean): string[] {
    const out: string[] = [];
    for (;;) {
      if (this.fence) {
        // Inside a code block: wait for its closing fence, then say one short note for the whole block.
        const firstLine = this.buf.indexOf("\n");
        if (firstLine < 0) break;
        const close = new RegExp(`\\n[ \\t]{0,3}${this.fence === "```" ? "```" : "~~~"}[^\\n]*(\\n|$)`).exec(
          this.buf.slice(firstLine),
        );
        if (!close || (!close[1] && !final)) break;
        out.push(CODE_NOTE);
        this.buf = this.buf.slice(firstLine + close.index + close[0].length);
        this.fence = null;
        continue;
      }
      const fence = FENCE_OPEN.exec(this.buf);
      const fenceAt = fence ? fence.index + fence[1].length : -1;
      const end = boundary(fenceAt >= 0 ? this.buf.slice(0, fenceAt) : this.buf);
      if (end > 0) {
        out.push(...speakable(this.buf.slice(0, end)));
        this.buf = this.buf.slice(end);
        continue;
      }
      if (fence) {
        out.push(...speakable(this.buf.slice(0, fenceAt)));
        this.fence = fence[2];
        this.buf = this.buf.slice(fenceAt);
        continue;
      }
      if (!final && this.buf.length > MAX_PENDING) {
        const cut = Math.max(this.buf.lastIndexOf(", ", MAX_PENDING), this.buf.lastIndexOf(" ", MAX_PENDING));
        if (cut > 0) {
          out.push(...speakable(this.buf.slice(0, cut + 1)));
          this.buf = this.buf.slice(cut + 1);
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
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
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

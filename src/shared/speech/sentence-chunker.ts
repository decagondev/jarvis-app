// Turns a reply's Markdown, arriving a few characters at a time, into speakable sentences as soon as each
// one is complete, so speech can start long before the reply has finished. Pure and runtime-neutral. It is the
// only way a reply becomes speech (S41): `toSpeakable` runs it over a whole reply, so streamed and replayed
// speech always say the same thing.
import { codeBlock, diagramBlock, type NoteBlock, Notes, tableBlock } from "./notes";
import { sentence, speakProse } from "./prose";

/** Words that end with a full stop without ending the sentence. */
const ABBREVIATIONS = new Set(
  "mr mrs ms dr prof sr jr st vs etc e.g i.e eg ie inc ltd co approx no fig cf al est dept mt ft".split(" "),
);
/** A sentence with no boundary in sight is split at a comma or space once it grows this long. */
const MAX_PENDING = 320;

const FENCE_OPEN = /(^|\n)[ \t]{0,3}(```|~~~)/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/;
/** A prose sentence that already says something is on screen: the next note would repeat it. */
const MENTIONS_SCREEN = /\bon (?:the )?screen\b/i;

/** A sentence to speak and where it ends in the reply's Markdown (S20: what was said before an interruption). */
export interface SpokenSpan {
  text: string;
  /** Characters of the reply (line endings counted as one) up to the end of this sentence. */
  end: number;
  /** The sentence as it appears on screen, when it does (S41); notes for code, tables and diagrams have none. */
  shown?: string;
  /** It ends a line, paragraph or note (S42): a natural place for a short pause. */
  lineEnd?: boolean;
}

export class SentenceChunker {
  private buf = "";
  private fence: { marker: string; info: string } | null = null;
  /** Characters of the reply already taken out of `buf`. */
  private consumed = 0;
  private notes = new Notes();
  /** Blocks waiting for their note, so neighbouring blocks share one. */
  private pending: NoteBlock[] = [];
  private pendingEnd = 0;
  private lastProse = "";
  /** The last character taken, to know when the buffer starts a new line. */
  private lastChar = "";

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
    if (this.fence) {
      const block = this.fenceBlock(this.fence.info, this.buf);
      this.take(this.buf.length);
      this.block(block);
      this.fence = null;
    } else if (this.buf.trim()) this.emit(out, this.take(this.buf.length), true);
    else this.take(this.buf.length);
    this.sayPending(out);
    return out;
  }

  /** Takes `n` characters off the front of the buffer, returning them. */
  private take(n: number): string {
    const head = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    this.consumed += n;
    if (head) this.lastChar = head.at(-1) ?? "";
    return head;
  }

  private fenceBlock(info: string, body: string): NoteBlock {
    return info.trim().toLowerCase().startsWith("mermaid") ? diagramBlock(body) : codeBlock(info);
  }

  private block(b: NoteBlock) {
    this.pending.push(b);
    this.pendingEnd = this.consumed;
  }

  /** Says the notes for the blocks seen since the last sentence, unless that sentence already pointed at them. */
  private sayPending(out: SpokenSpan[]) {
    if (!this.pending.length) return;
    const blocks = this.pending;
    this.pending = [];
    if (MENTIONS_SCREEN.test(this.lastProse)) {
      this.lastProse = "";
      return;
    }
    for (const text of this.notes.say(blocks)) out.push({ text, end: this.pendingEnd, lineEnd: true });
    this.lastProse = "";
  }

  private emit(out: SpokenSpan[], markdown: string, final = false) {
    const prose = speakProse(markdown);
    if (!prose.text) return;
    this.sayPending(out);
    // A line break ends a phrase: it gets a full stop, so the voice pauses there as it would at a paragraph.
    const ended = final || markdown.endsWith("\n");
    const text = ended ? sentence(prose.text) : prose.text;
    const shown = ended ? sentence(prose.shown) : prose.shown;
    // The model's own words, not ours: "the code on screen" said for inline code isn't the reply pointing at a block.
    this.lastProse = prose.shown;
    out.push({ text, shown, end: this.consumed, ...(ended ? { lineEnd: true } : {}) });
  }

  /** At a line start: takes a whole code fence opening, table or display-maths block. False if none (or not yet). */
  private startBlock(final: boolean): "taken" | "wait" | "none" {
    const fence = /^[ \t]{0,3}(```|~~~)([^\n]*)\n/.exec(this.buf);
    if (fence) {
      this.take(fence[0].length);
      this.fence = { marker: fence[1], info: fence[2] };
      return "taken";
    }
    if (/^[ \t]{0,3}(```|~~~)[^\n]*$/.test(this.buf)) return final ? "none" : "wait";
    // The start of a fence or display maths may still be arriving.
    if (/^[ \t]*(`{1,2}|~{1,2}|\$|\\)$/.test(this.buf)) return final ? "none" : "wait";
    const maths = /^[ \t]*(\$\$|\\\[)/.exec(this.buf);
    if (maths) {
      const close = maths[1] === "$$" ? "$$" : "\\]";
      const at = this.buf.indexOf(close, maths[0].length);
      if (at < 0) {
        if (!final) return "wait";
        this.take(this.buf.length);
      } else {
        const lineEnd = this.buf.indexOf("\n", at + close.length);
        if (lineEnd < 0 && !final) return "wait";
        this.take(lineEnd < 0 ? this.buf.length : lineEnd + 1);
      }
      this.block({ kind: "maths" });
      return "taken";
    }
    if (/^[ \t]*\|/.test(this.buf)) {
      const lines = this.buf.split("\n");
      // Need the header and the line after it, complete, to know whether this is a table.
      if (lines.length < 3 && !final) return "wait";
      if (!TABLE_SEPARATOR.test(lines[1] ?? "")) return "none";
      // The table ends at the first line that isn't a row; until the reply ends, the last line may still be arriving.
      const complete = final ? lines.length : lines.length - 1;
      let n = 2;
      while (n < complete && /^[ \t]*\|/.test(lines[n])) n++;
      if (n === complete && !final) return "wait";
      const rows = lines.slice(0, n).join("\n");
      this.take(Math.min(this.buf.length, rows.length + 1));
      this.block(tableBlock(rows));
      return "taken";
    }
    return "none";
  }

  private drain(final: boolean): SpokenSpan[] {
    const out: SpokenSpan[] = [];
    for (;;) {
      if (this.fence) {
        // Inside a code block: wait for its closing fence, then note the whole block.
        const close = new RegExp(`(^|\\n)[ \\t]{0,3}${this.fence.marker === "```" ? "```" : "~~~"}[^\\n]*(\\n|$)`).exec(
          this.buf,
        );
        if (!close || (!close[2] && !final)) break;
        const body = this.buf.slice(0, close.index);
        this.take(close.index + close[0].length);
        this.block(this.fenceBlock(this.fence.info, body));
        this.fence = null;
        continue;
      }
      const atLineStart = this.consumed === 0 || this.lastChar === "\n";
      if (atLineStart) {
        // Blank lines between blocks keep neighbouring blocks together.
        const blank = /^[ \t]*\n/.exec(this.buf);
        if (blank) {
          this.take(blank[0].length);
          continue;
        }
        const started = this.startBlock(final);
        if (started === "taken") continue;
        if (started === "wait") break;
        // Prose follows: the blocks before it are a complete run, so their note can be said now.
        if (this.buf.trim()) this.sayPending(out);
      }
      const fence = FENCE_OPEN.exec(this.buf);
      const fenceAt = fence ? fence.index + fence[1].length : -1;
      const end = boundary(fenceAt >= 0 ? this.buf.slice(0, fenceAt) : this.buf);
      if (end > 0) {
        this.emit(out, this.take(end));
        continue;
      }
      if (fenceAt > 0) {
        this.emit(out, this.take(fenceAt));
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

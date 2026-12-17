import { describe, expect, it } from "vitest";
import { boundary, SentenceChunker, type SpokenSpan } from "./sentence-chunker";

/** Feeds `text` in pieces of `size` characters and collects every sentence, noting when each appeared. */
function stream(text: string, size = 3) {
  const c = new SentenceChunker();
  const out: { at: number; text: string }[] = [];
  for (let i = 0; i < text.length; i += size) {
    for (const s of c.push(text.slice(i, i + size))) out.push({ at: i + size, text: s });
  }
  for (const s of c.flush()) out.push({ at: text.length, text: s });
  return out;
}
const sentences = (text: string, size = 3) => stream(text, size).map((s) => s.text);

describe("SentenceChunker (S17)", () => {
  it("emits each sentence as soon as the space after it arrives", () => {
    const out = stream("Sure. Here is the plan! Does it work? Yes");
    expect(out.map((s) => s.text)).toEqual(["Sure.", "Here is the plan!", "Does it work?", "Yes"]);
    // "Sure." was ready long before the reply ended.
    expect(out[0].at).toBeLessThanOrEqual(9);
  });

  it("gives the same sentences however the text is split", () => {
    const text = "First one. Second, with a comma. Third has **bold** text. Done.";
    const expected = ["First one.", "Second, with a comma.", "Third has bold text.", "Done."];
    for (const size of [1, 2, 5, 17, 100]) expect(sentences(text, size)).toEqual(expected);
  });

  it("does not end a sentence at abbreviations, initials, decimals or list numbers", () => {
    expect(sentences("Ask Dr. Smith about it, e.g. tomorrow. Pi is 3.14 today. J. R. R. Tolkien wrote it. ")).toEqual([
      "Ask Dr. Smith about it, e.g. tomorrow.",
      "Pi is 3.14 today.",
      "J. R. R. Tolkien wrote it.",
    ]);
    expect(sentences("Steps:\n1. Open it.\n2. Close it.\n")).toEqual(["Steps:", "Open it.", "Close it."]);
    expect(sentences("It sold in 2024. Then it stopped.")).toEqual(["It sold in 2024.", "Then it stopped."]);
  });

  it("speaks list items, headings and paragraphs as separate phrases without Markdown", () => {
    expect(sentences("## Options\n\n- Fast mode\n- Careful mode\n\nPick one.")).toEqual([
      "Options.",
      "Fast mode.",
      "Careful mode.",
      "Pick one.",
    ]);
  });

  it("replaces a code block with one note, said once the block closes, and ignores dots inside it", () => {
    const out = stream("Try this:\n```ts\nconst a = 1. b = 2.\nfoo();\n```\nThat prints it. ", 4);
    expect(out.map((s) => s.text)).toEqual(["Try this:", "The code is on screen.", "That prints it."]);
    expect(sentences("Look:\n```\nunfinished. code. here")).toEqual(["Look:", "The code is on screen."]);
  });

  it("does not split inside inline code, and reads links by their text", () => {
    expect(sentences("Run `a. b. c` now. See [the docs. Really](https://x.test/a.b) please. ")).toEqual([
      "Run a. b. c now.",
      "See the docs. Really please.",
    ]);
  });

  it("splits a very long sentence with no full stop at a comma or space", () => {
    const long = `${"word, ".repeat(80)}end`;
    const out = sentences(long, 10);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((s) => s.length <= 330)).toBe(true);
    expect(out.join(" ").replace(/\s+/g, " ")).toBe(long);
  });

  it("emits nothing for empty or symbol-only input", () => {
    expect(sentences("")).toEqual([]);
    expect(sentences("---\n\n| --- |\n")).toEqual([]);
  });

  it("boundary waits for the character after the full stop", () => {
    expect(boundary("Hi.")).toBe(0);
    expect(boundary("Hi. ")).toBe(4);
    expect(boundary('He said "yes." Then')).toBe(15);
  });
});

describe("spoken spans (S20)", () => {
  it("each sentence carries where it ends in the reply, so an interruption keeps exactly what was said", () => {
    const md = "Hello **there**. It's [a link](https://x.y) today!\n\n```js\nlet a = 1;\n```\nDone now. Tail";
    const c = new SentenceChunker();
    const spans: SpokenSpan[] = [];
    for (let i = 0; i < md.length; i += 7) spans.push(...c.pushSpans(md.slice(i, i + 7)));
    spans.push(...c.flushSpans());
    expect(spans.map((s) => s.text)).toEqual([
      "Hello there.",
      "It's a link today!",
      "The code is on screen.",
      "Done now.",
      "Tail",
    ]);
    const cut = (n: number) => md.slice(0, spans[n].end).trimEnd();
    expect(cut(0)).toBe("Hello **there**.");
    expect(cut(1)).toBe("Hello **there**. It's [a link](https://x.y) today!");
    expect(cut(2).endsWith("```")).toBe(true);
    expect(cut(3).endsWith("Done now.")).toBe(true);
    expect(spans[4].end).toBe(md.length);
    // Every cut is a prefix of the reply, ending in order.
    for (let i = 1; i < spans.length; i++) expect(spans[i].end).toBeGreaterThan(spans[i - 1].end);
  });

  it("long text split at a space and an unclosed code block at the end have ends too", () => {
    const c = new SentenceChunker();
    const long = `${"word ".repeat(80)}`;
    const first = c.pushSpans(long);
    expect(first).toHaveLength(1);
    expect(long.slice(0, first[0].end).endsWith(" ")).toBe(true);
    const rest = c.pushSpans("\n```\ncode");
    expect(rest.length).toBeLessThanOrEqual(1);
    const last = c.flushSpans();
    expect(last.at(-1)).toEqual({ text: "The code is on screen.", end: long.length + "\n```\ncode".length });
  });

  it("never ends a sentence inside display maths (S39)", () => {
    expect(boundary("$$\nx = 1. y = 2.\n$$ Done. More")).toBe("$$\nx = 1. y = 2.\n$$ Done. ".length);
    expect(boundary("\\[ a. b. \\] Next. ")).toBe("\\[ a. b. \\] Next. ".length);
    expect(boundary("$$ not closed. yet")).toBe(0);
  });
});

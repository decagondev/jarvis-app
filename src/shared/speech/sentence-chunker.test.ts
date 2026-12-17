import { describe, expect, it } from "vitest";
import { boundary, SentenceChunker, type SpokenSpan } from "./sentence-chunker";
import { toSpeakable } from "./speakable";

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
    expect(out.map((s) => s.text)).toEqual(["Sure.", "Here is the plan!", "Does it work?", "Yes."]);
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
      "Ask Dr. Smith about it, for example tomorrow.",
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
    expect(out.map((s) => s.text)).toEqual(["Try this:", "I've put the TypeScript on screen.", "That prints it."]);
    expect(sentences("Look:\n```\nunfinished. code. here")).toEqual(["Look:", "I've put the code on screen."]);
    // The note is said as soon as the next line shows no other block follows, before its sentence completes.
    const note = out.find((s) => s.text.startsWith("I've put"));
    expect(note?.at).toBeLessThanOrEqual("Try this:\n```ts\nconst a = 1. b = 2.\nfoo();\n```\nThat".length);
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
    // The end of the reply ends the last phrase with a full stop.
    expect(out.join(" ").replace(/\s+/g, " ")).toBe(`${long}.`);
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
      "I've put the JavaScript on screen.",
      "Done now.",
      "Tail.",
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
    expect(last.at(-1)).toEqual({
      text: "I've put the code on screen.",
      end: long.length + "\n```\ncode".length,
      lineEnd: true,
    });
  });

  it("never ends a sentence inside display maths (S39)", () => {
    expect(boundary("$$\nx = 1. y = 2.\n$$ Done. More")).toBe("$$\nx = 1. y = 2.\n$$ Done. ".length);
    expect(boundary("\\[ a. b. \\] Next. ")).toBe("\\[ a. b. \\] Next. ".length);
    expect(boundary("$$ not closed. yet")).toBe(0);
  });
});

describe("natural spoken notes (S41)", () => {
  const RICH = [
    "Here's the plan for v2.1, e.g. the 5 GB cache.",
    "",
    "```py",
    "print('a. b.')",
    "```",
    "",
    "```py",
    "print(2)",
    "```",
    "",
    "| Planet | Size (km) | Moons |",
    "|---|---|---|",
    "| Mars | 6779 | 2 |",
    "| Venus | 12104 | 0 |",
    "",
    "```mermaid",
    "flowchart TD",
    "  A --> B",
    "```",
    "",
    "$$",
    "E = mc^2",
    "$$",
    "",
    "> [!TIP]",
    "> Call `render()` first 🎉",
    "",
    "That's 50% done.",
  ].join("\n");

  function spans(text: string, size: number) {
    const c = new SentenceChunker();
    const out: SpokenSpan[] = [];
    for (let i = 0; i < text.length; i += size) out.push(...c.pushSpans(text.slice(i, i + size)));
    out.push(...c.flushSpans());
    return out;
  }

  it("says the same thing however the reply arrives, and the same as toSpeakable", () => {
    const whole = spans(RICH, RICH.length);
    expect(whole.map((s) => s.text)).toEqual([
      "Here's the plan for version 2.1, for example the 5 gigabytes cache.",
      "I've put two Python snippets on screen.",
      "I've put a table on screen with two rows comparing size and moons.",
      "There's a flowchart on screen.",
      "I've put the formula on screen.",
      "Tip.",
      "Call render first.",
      "That's 50 percent done.",
    ]);
    for (const size of [1, 2, 3, 7, 50]) expect(spans(RICH, size)).toEqual(whole);
    expect(toSpeakable(RICH)).toBe(whole.map((s) => s.text).join(" "));
  });

  it("keeps each sentence's on-screen words for the highlight, and none for notes", () => {
    const out = spans(RICH, 5);
    expect(out[0].shown).toBe("Here's the plan for v2.1, e.g. the 5 GB cache.");
    expect(out[6].shown).toBe("Call render() first 🎉.");
    expect(out.slice(1, 5).every((s) => s.shown === undefined)).toBe(true);
  });

  it("skips a note the reply has already said", () => {
    expect(sentences("I've put the script on screen.\n```py\nx = 1\n```\nRun it.")).toEqual([
      "I've put the script on screen.",
      "Run it.",
    ]);
    // Only the blocks right after it: a later block gets its note.
    expect(sentences("It's on screen.\n```py\nx\n```\nThen:\n```sql\ny\n```\nDone.")).toEqual([
      "It's on screen.",
      "Then:",
      "I've put the SQL on screen.",
      "Done.",
    ]);
  });

  it("still notes a block after a sentence whose inline code was read as 'the code on screen'", () => {
    expect(sentences("For Oracle, use `FETCH FIRST 10 ROWS ONLY ALWAYS`:\n```sql\nx\n```\nDone.")).toEqual([
      "For Oracle, use the code on screen:",
      "I've put the SQL on screen.",
      "Done.",
    ]);
    expect(sentences("Use a name (e.g. `created_at`) here.")).toEqual(["Use a name (for example created at) here."]);
  });

  it("never says the same note twice in a row across a reply", () => {
    const md = Array.from({ length: 4 }, (_, i) => `Step ${i + 1}:\n\`\`\`ts\nx\n\`\`\`\n`).join("");
    const notes = sentences(md).filter((s) => s.includes("on screen"));
    expect(notes).toHaveLength(4);
    for (let i = 1; i < notes.length; i++) expect(notes[i]).not.toBe(notes[i - 1]);
  });

  it("waits for a fence or table split across deltas before deciding", () => {
    expect(spans("A.\n```py\nx\n```\n`", 1).map((s) => s.text)).toEqual(["A.", "I've put the Python on screen."]);
    expect(sentences("| a | b |\n|---|---|\n| 1 | 2 |\nAfter.", 1)).toEqual([
      "There's a table on screen with one row comparing b.",
      "After.",
    ]);
  });
});

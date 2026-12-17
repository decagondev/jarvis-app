// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SentenceChunker, type SpokenSpan } from "../../../shared/speech/sentence-chunker";
import { renderMarkdown } from "../../lib/markdown";
import { findSpokenRange } from "./highlight";

const reply = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};

describe("findSpokenRange (S17)", () => {
  it("finds a spoken sentence across Markdown formatting and links", () => {
    const root = reply('<p>Sure. Here is <strong>bold</strong> and <a href="https://x.test">a guide</a>. Done.</p>');
    expect(findSpokenRange(root, "Here is bold and a guide.")?.range.toString()).toBe("Here is bold and a guide");
    expect(findSpokenRange(root, "Sure.")?.range.toString()).toBe("Sure");
  });

  it("matches list items and table rows whose spoken form adds or drops punctuation", () => {
    const root = reply("<ul><li>Fast mode</li><li>Careful mode</li></ul><table><tr><td>A</td><td>1</td></tr></table>");
    expect(findSpokenRange(root, "Careful mode.")?.range.toString()).toBe("Careful mode");
    expect(findSpokenRange(root, "A, 1.")?.range.toString()).toBe("A1");
  });

  it("never matches a code block's header (its language and Copy button)", () => {
    const root = reply(
      '<div class="code-head" data-no-speak=""><span>Python</span><button>Copy</button></div><p>Copy the Python file.</p>',
    );
    const found = findSpokenRange(root, "Python");
    expect(found?.range.startContainer.parentElement?.tagName).toBe("P");
    expect(findSpokenRange(reply('<div data-no-speak=""><span>Copy</span></div>'), "Copy")).toBeNull();
  });

  it("finds the next occurrence of a repeated sentence, and nothing for text not on screen", () => {
    const root = reply("<p>Yes. No. Yes.</p>");
    const first = findSpokenRange(root, "Yes.");
    const second = findSpokenRange(root, "Yes.", first?.end);
    expect(second?.start).toBeGreaterThan(first?.start ?? 0);
    expect(findSpokenRange(root, "The code is on screen.")).toBeNull();
    expect(findSpokenRange(root, "...")).toBeNull();
  });
});

describe("highlight after normalisation (S41)", () => {
  const MD = [
    "Install v2.1 first, e.g. with 5 GB free.",
    "",
    "- Open `src/app/main.ts` → Settings",
    "- Set `MAX_TOKENS` to 50%",
    "",
    "```py",
    "print(1)",
    "```",
    "",
    "| Name | Speed (ms) |",
    "|---|---|",
    "| Groq | 10 |",
    "",
    "The area is $\\pi r^2$ for a circle 🎉.",
    "",
    "> [!NOTE]",
    "> Ranges like 5-10 GHz work too.",
  ].join("\n");

  function spans(size: number) {
    const c = new SentenceChunker();
    const out: SpokenSpan[] = [];
    for (let i = 0; i < MD.length; i += size) out.push(...c.pushSpans(MD.slice(i, i + size)));
    return [...out, ...c.flushSpans()];
  }

  it("finds every spoken sentence on screen by its on-screen words, though its spoken words changed", () => {
    const root = reply(renderMarkdown(MD));
    const said = spans(4);
    const prose = said.filter((s) => s.shown);
    expect(prose.length).toBeGreaterThanOrEqual(6);
    // Normalised: the spoken words alone would not be found.
    expect(prose[0].text).toBe("Install version 2.1 first, for example with 5 gigabytes free.");
    expect(findSpokenRange(root, prose[0].text)).toBeNull();
    let from = 0;
    for (const s of prose) {
      const found = findSpokenRange(root, s.shown ?? "", from);
      expect(found, s.shown).not.toBeNull();
      from = found?.end ?? from;
    }
    expect(findSpokenRange(root, prose[0].shown ?? "")?.range.toString()).toBe(
      "Install v2.1 first, e.g. with 5 GB free",
    );
  });

  it("highlights nothing for notes, which aren't on screen", () => {
    const root = reply(renderMarkdown(MD));
    const notes = spans(MD.length).filter((s) => !s.shown);
    expect(notes.map((n) => n.text)).toEqual([
      "I've put the Python on screen.",
      "I've put a table on screen with one row comparing speed.",
    ]);
    for (const n of notes) expect(findSpokenRange(root, n.text)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { languageLabel, languageOf } from "../../shared/markdown/code-languages";
import { holdBackPartial, renderMarkdown, splitFootnotes, toBlocks } from "./markdown";

describe("rich Markdown (S36)", () => {
  it("renders headings, nested and task lists, quotes, rules and strikethrough", () => {
    const html = renderMarkdown(
      "## Plan\n\n1. First\n   - nested\n2. Second\n\n- [x] done\n- [ ] todo\n\n> quoted\n\n---\n\n~~old~~",
    );
    expect(html).toContain("<h2>Plan</h2>");
    expect(html).toMatch(/<ol>\s*<li>First\s*<ul>\s*<li>nested<\/li>/);
    expect(html).toContain('<input type="checkbox" disabled checked aria-label="Done"> done');
    expect(html).toContain('<input type="checkbox" disabled aria-label="Not done"> todo');
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<hr>");
    expect(html).toContain("<del>old</del>");
  });

  it("puts tables in a focusable scrolling region named by their columns", () => {
    const html = renderMarkdown("| **a** | b |\n| - | - |\n| 1 | 2 |");
    expect(html).toMatch(/^<div class="table-wrap" role="region" aria-label="Table: a, b" tabindex="0"><table>/);
    expect(html).toContain("<td>2</td>");
    expect(renderMarkdown('| <x> & "y" |\n| - |\n| 1 |')).toContain(
      'aria-label="Table: &lt;x&gt; &amp; &quot;y&quot;"',
    );
  });

  it("lists footnotes at the end, numbered in the order they are defined", () => {
    const src = "Fact one[^a] and two[^b].\n\n[^b]: Second source\n[^a]: First **source**";
    const html = renderMarkdown(src);
    expect(html).toContain('one<sup class="fn-ref">[2]</sup>');
    expect(html).toContain('two<sup class="fn-ref">[1]</sup>');
    expect(html).toMatch(
      /<section class="footnotes" aria-label="Footnotes"><ol><li>Second source<\/li><li>First <strong>source<\/strong><\/li><\/ol><\/section>$/,
    );
    expect(html).not.toContain("[^");
  });

  it("leaves a [^x] without a definition as text, and footnotes can't smuggle HTML", () => {
    expect(renderMarkdown("Odd [^nope] text")).toContain("[^nope]");
    const html = renderMarkdown("x[^1]\n\n[^1]: <img src=x onerror=alert(1)> [bad](javascript:alert(1))");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(splitFootnotes("no notes here").notes).toEqual([]);
  });

  it("makes code blocks their own blocks, with language, text and whether the fence has closed", () => {
    const blocks = toBlocks("Intro\n\n```TS title\nconst a = 1;\n```\n\nAfter");
    expect(blocks.map((b) => b.kind)).toEqual(["html", "code", "html"]);
    expect(blocks[1]).toMatchObject({ kind: "code", lang: "ts", text: "const a = 1;", closed: true });
    const open = toBlocks("```python\nprint(1)\n");
    expect(open[0]).toMatchObject({ kind: "code", lang: "python", closed: false });
    expect(toBlocks("    indented()")[0]).toMatchObject({ kind: "code", lang: "", closed: true });
  });

  it("renders a finished reply exactly as a fresh render of the same text, after streaming", () => {
    const full =
      "# Title\n\nSome **text** with a [link](https://example.com).\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nlet x;\n```\n\nEnd[^n]\n\n[^n]: note";
    const cache = new Map<string, string>();
    for (let i = 1; i <= full.length; i += 7) toBlocks(full.slice(0, i), cache);
    expect(toBlocks(full, cache)).toEqual(toBlocks(full));
  });

  it("re-renders only the blocks that changed as a reply grows, and forgets the old versions", () => {
    const cache = new Map<string, string>();
    let renders = 0;
    const count = () => renders++;
    const base = "First paragraph.\n\nSecond paragraph.\n\nThird";
    toBlocks(base, cache, count);
    expect(renders).toBe(3);
    renders = 0;
    toBlocks(`${base} grows`, cache, count);
    expect(renders).toBe(1);
    expect(cache.size).toBe(3);
  });

  it("holds back a lone table header row while streaming, until the next line arrives", () => {
    expect(holdBackPartial("Here:\n\n| a | b |")).toBe("Here:\n\n");
    expect(holdBackPartial("| a | b |")).toBe("");
    expect(holdBackPartial("Here:\n\n| a | b |\n| - |")).toBe("Here:\n\n| a | b |\n| - |");
    expect(holdBackPartial("Pipes | inside prose")).toBe("Pipes | inside prose");
  });
});

describe("code languages", () => {
  it.each([
    ["ts", "TypeScript"],
    ["PY", "Python"],
    ["ps1", "PowerShell"],
    ["yml", "YAML"],
    ["c++", "C++"],
    ["sh", "Bash"],
    ["", "Code"],
    ["elm", "elm"],
    ["<script>", "Code"],
  ])("labels %s as %s", (info, label) => {
    expect(languageLabel(info)).toBe(label);
  });

  it("knows ids for aliases and nothing for unknown names", () => {
    expect(languageOf("golang")?.id).toBe("go");
    expect(languageOf("cobol")).toBeNull();
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./build.mjs";
import { renderMarkdown } from "./markdown.mjs";
import { DIAGRAM_DIR, diagramFile, diagramText, findDiagrams, missingDiagrams, THEMES } from "./mermaid.mjs";

describe("Mermaid diagrams", () => {
  const diagrams = findDiagrams(ROOT);

  it("finds the architecture diagrams", () => {
    expect(diagrams.length).toBeGreaterThanOrEqual(3);
  });

  it("every diagram has a light and a dark SVG, so an edited diagram cannot ship stale", () => {
    expect(missingDiagrams(ROOT).map((d) => d.file)).toEqual([]);
  });

  it("keeps no SVG that no diagram uses", () => {
    const wanted = new Set(diagrams.flatMap((d) => THEMES.map((t) => diagramFile(d.source, t))));
    const files = readdirSync(resolve(ROOT, DIAGRAM_DIR)).filter((f) => f.endsWith(".svg"));
    expect(files.filter((f) => !wanted.has(f))).toEqual([]);
  });

  it("every diagram has a title and a description for its alt text and caption", () => {
    for (const d of diagrams) {
      const t = diagramText(d.source);
      expect(t.title, d.file).not.toBe("Diagram");
      expect(t.description.length, d.file).toBeGreaterThan(20);
    }
  });

  it("renders a figure with both theme images, a caption and the source, never the raw block", () => {
    const src = diagrams[0].source;
    const { html } = renderMarkdown(`\`\`\`mermaid\n${src}\`\`\``);
    expect(html).toContain(`/assets/diagrams/${diagramFile(src, "light")}`);
    expect(html).toContain(`/assets/diagrams/${diagramFile(src, "dark")}`);
    expect(html).toContain(`alt="${diagramText(src).description.replace(/"/g, "&quot;")}"`);
    expect(html).toContain("<figcaption>");
    expect(html).toContain("<summary>Diagram source</summary>");
    expect(html).not.toMatch(/accTitle|accDescr/);
  });

  it("the SVGs carry no script (they are shown as images under a strict CSP)", () => {
    for (const f of readdirSync(resolve(ROOT, DIAGRAM_DIR))) {
      expect(readFileSync(resolve(ROOT, DIAGRAM_DIR, f), "utf8"), f).not.toMatch(/<script|on\w+="/i);
    }
  });
});

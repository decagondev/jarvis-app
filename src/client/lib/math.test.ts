// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("./katex.css", () => ({}));
const { renderMath } = await import("./math");

const root = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};

describe("renderMath (S39)", () => {
  it("draws inline and display maths with KaTeX, once", () => {
    const el = root(
      '<span class="math" data-tex="\\frac{a}{b}">x</span><div class="math math-display" data-tex="E=mc^2">y</div>',
    );
    expect(renderMath(el)).toBe(2);
    expect(el.querySelector(".math .katex")).not.toBeNull();
    expect(el.querySelector(".math-display .katex-display")).not.toBeNull();
    expect(el.querySelectorAll("[data-math=drawn]")).toHaveLength(2);
    expect(renderMath(el)).toBe(0);
  });

  it("leaves invalid TeX showing as its source", () => {
    const el = root('<span class="math" data-tex="\\frac{a">x</span>');
    expect(renderMath(el)).toBe(0);
    expect(el.textContent).toBe("\\frac{a");
    expect(el.querySelector("[data-math=source]")).not.toBeNull();
  });

  it("refuses commands that need trust, such as links and images", () => {
    for (const tex of [
      "\\href{javascript:alert(1)}{x}",
      "\\url{https://evil.example}",
      "\\includegraphics{https://t.example/p.png}",
    ]) {
      const el = root(`<span class="math" data-tex="${tex}">x</span>`);
      renderMath(el);
      expect(el.querySelector("a, img, [href], [src]")).toBeNull();
    }
  });
});

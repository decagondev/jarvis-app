// Maths in replies (S39), imported on demand when a reply contains maths. KaTeX draws each placeholder that
// lib/markdown left (`[data-tex]`). It runs without `trust`, so commands like \href and \includegraphics are
// refused, and TeX it can't parse is left showing as its source.
import katex from "katex";
import "./katex.css";

/** Draws every maths placeholder under `root` that hasn't been drawn yet. Returns how many were drawn. */
export function renderMath(root: HTMLElement): number {
  let drawn = 0;
  for (const el of root.querySelectorAll<HTMLElement>("[data-tex]:not([data-math])")) {
    const tex = el.dataset.tex ?? "";
    try {
      katex.render(tex, el, {
        displayMode: el.classList.contains("math-display"),
        throwOnError: true,
        trust: false,
        strict: "ignore",
        maxSize: 20,
        maxExpand: 500,
        output: "htmlAndMathml",
      });
      el.dataset.math = "drawn";
      drawn++;
    } catch {
      el.textContent = tex; // invalid TeX: keep showing its source
      el.dataset.math = "source";
    }
  }
  return drawn;
}

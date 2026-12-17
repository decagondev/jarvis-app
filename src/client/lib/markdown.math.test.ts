import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

const span = (tex: string) => `<span class="math" data-tex="${tex}" data-no-speak="">${tex}</span>`;
const div = (tex: string) =>
  `<div class="math math-display" data-tex="${tex}" data-no-speak="" tabindex="0">${tex}</div>`;

describe("maths placeholders (S39)", () => {
  it.each([
    ["Area $\\pi r^2$ here", span("\\pi r^2")],
    ["Inline \\(a+b\\) too", span("a+b")],
    ["Shown $$E=mc^2$$ inline", div("E=mc^2")],
    ["Also \\[x^2\\] inline", div("x^2")],
  ])("renders %s as a placeholder holding its TeX", (src, html) => {
    expect(renderMarkdown(src)).toContain(html);
  });

  it("renders display maths on its own lines as a block", () => {
    expect(renderMarkdown("Before\n\n$$\n\\sum_{i=1}^n i\n$$\n\nAfter")).toContain(div("\\sum_{i=1}^n i"));
    expect(renderMarkdown("\\[\n\\frac{a}{b}\n\\]")).toContain(div("\\frac{a}{b}"));
  });

  it.each([
    "It costs $5 and $10.",
    "Prices: $5, $10 and $20",
    "Pay $ 5 now and $ 6 later",
    "Ranges like $5-$10 are prices",
    "I paid $ 20 and got 5$ back",
    "Use `$x$` in code",
    "A lone $ sign",
  ])("leaves %s alone", (src) => {
    expect(renderMarkdown(src)).not.toContain('class="math');
  });

  it("escapes TeX that tries to smuggle HTML", () => {
    const html = renderMarkdown('$<img src=x onerror="alert(1)">$');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("callouts (S39)", () => {
  it.each([
    ["NOTE", "note", "Note"],
    ["tip", "tip", "Tip"],
    ["IMPORTANT", "important", "Important"],
    ["WARNING", "warning", "Warning"],
    ["CAUTION", "caution", "Caution"],
  ])("renders [!%s] as a labelled callout", (marker, kind, label) => {
    const html = renderMarkdown(`> [!${marker}]\n> Mind the gap.`);
    expect(html).toContain(`<div class="callout callout-${kind}" role="note" aria-label="${label}">`);
    expect(html).toContain(`<p class="callout-title"><span class="callout-icon" aria-hidden="true">`);
    expect(html).toContain(`${label}</p><p>Mind the gap.</p>`);
    expect(html).not.toContain("[!");
  });

  it("handles a callout whose text is a separate paragraph, and leaves plain quotes alone", () => {
    expect(renderMarkdown("> [!TIP]\n>\n> Use pnpm.")).toMatch(/Tip<\/p><p>Use pnpm\.<\/p>/);
    expect(renderMarkdown("> Just a quote.")).toBe("<blockquote>\n<p>Just a quote.</p>\n</blockquote>\n");
    expect(renderMarkdown("> [!UNKNOWN] text")).toContain("<blockquote>");
  });

  it("keeps the sanitiser's rules inside callouts", () => {
    const html = renderMarkdown("> [!NOTE]\n> <script>alert(1)</script>\n>\n> A [link](javascript:alert(1)).");
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/href=["']?javascript/i);
    expect(html).toContain("A link.");
  });
});

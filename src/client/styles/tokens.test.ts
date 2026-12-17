// WCAG AA contrast for every text/background pair the UI uses, in both themes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(import.meta.dirname, "tokens.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--jv-([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

const light = block(":root");
const dark = { ...light, ...block(':root[data-theme="dark"]') };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: [string, string][] = [
  ["text", "canvas"],
  ["text", "surface"],
  ["text", "surface-2"],
  ["text-muted", "canvas"],
  ["text-muted", "surface"],
  ["text-muted", "surface-2"],
  ["accent", "surface"],
  ["accent", "canvas"],
  ["accent-contrast", "accent"],
  ["text", "accent-soft"],
  ["danger", "surface"],
  ["success", "surface"],
  ["warning", "surface"],
  // Syntax highlighting (S37): every token colour on the code block background.
  ...[
    "keyword",
    "string",
    "comment",
    "function",
    "constant",
    "parameter",
    "punctuation",
    "inserted",
    "deleted",
    "changed",
  ].map((t): [string, string] => [`code-${t}`, "surface-2"]),
];

describe.each([
  ["light", light],
  ["dark", dark],
])("design tokens: %s theme", (_name, theme) => {
  it.each(TEXT_PAIRS)("%s on %s meets WCAG AA (4.5:1)", (fg, bg) => {
    expect(theme[fg], fg).toBeDefined();
    expect(theme[bg], bg).toBeDefined();
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it("focus ring is visible against the canvas (3:1, non-text)", () => {
    expect(contrast(theme.focus, theme.canvas)).toBeGreaterThanOrEqual(3);
  });
});

describe("theme blocks stay in sync", () => {
  it("the OS-dark block repeats the explicit dark block exactly", () => {
    const explicit = css.slice(
      css.indexOf(':root[data-theme="dark"] {'),
      css.indexOf("@media (prefers-color-scheme: dark)"),
    );
    const media = css.slice(
      css.indexOf(':root:not([data-theme="light"]) {'),
      css.indexOf("@media (prefers-reduced-motion"),
    );
    const vars = (s: string) => [...s.matchAll(/(--jv-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => `${m[1]}=${m[2]}`);
    expect(vars(media)).toEqual(vars(explicit));
  });
});

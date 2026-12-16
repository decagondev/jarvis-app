// Links in running text must not rely on colour alone (WCAG 1.4.1). jsdom cannot compute styles, so
// axe's link-in-text-block rule only runs in a real browser; this guards the base rule that satisfies it.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(import.meta.dirname, "../index.css"), "utf8");

describe("base link style", () => {
  it("underlines links by default", () => {
    const rule = /@layer base\s*{[\s\S]*?\n {2}a {([^}]*)}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/text-decoration:\s*underline/);
  });
});

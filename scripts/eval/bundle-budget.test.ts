import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkBudget, measure } from "./bundle-budget.mjs";

function dist(files: Record<string, string>, html: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "budget-"));
  mkdirSync(path.join(dir, "assets"));
  writeFileSync(path.join(dir, "index.html"), html);
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, "assets", name), body);
  return dir;
}

describe("bundle budget (S37)", () => {
  it("measures the entry's scripts and styles and the AppShell chunk, gzipped, ignoring lazy chunks", () => {
    const big = "x".repeat(50_000);
    const dir = dist(
      {
        "index-a.js": "a".repeat(1000),
        "index-a.css": "b".repeat(1000),
        "AppShell-z.js": "c".repeat(2000),
        "shiki-q.js": big,
      },
      '<script type="module" src="/assets/index-a.js"></script><link rel="stylesheet" href="/assets/index-a.css">',
    );
    const sizes = measure(dir);
    expect(sizes.entry).toBeGreaterThan(0);
    expect(sizes.entry).toBeLessThan(200);
    expect(sizes.shell).toBeLessThan(100);
  });

  it("fails when either budget is exceeded", () => {
    expect(checkBudget({ entry: 10, shell: 10 }, { entry: 10, shell: 10 }).ok).toBe(true);
    expect(checkBudget({ entry: 11, shell: 10 }, { entry: 10, shell: 10 }).ok).toBe(false);
    expect(checkBudget({ entry: 10, shell: 11 }, { entry: 10, shell: 10 }).ok).toBe(false);
  });

  it("refuses a build without an entry or shell chunk", () => {
    expect(() => measure(dist({}, "<html></html>"))).toThrow(/not found/);
  });
});

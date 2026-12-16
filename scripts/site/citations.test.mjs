import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseRegisters } from "./devlog.mjs";

// Every BUG-NNN or RISK-NN cited anywhere must exist in the register, so a citation never points at
// nothing (S34). The register itself defines the ids.
const ROOT = resolve(import.meta.dirname, "../..");
const REGISTER = "docs/BUGS_AND_MITIGATIONS.md";
const SKIP = new Set(["node_modules", ".git", "site-dist", "dist", ".wrangler", "site"]);
// Test files may use made-up ids as fixtures.
const isFixture = (f) => /\.test\.(m?js|tsx?)$/.test(f);

function files(dir, out = []) {
  for (const e of readdirSync(resolve(ROOT, dir), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const rel = join(dir, e.name).replace(/\\/g, "/");
    if (e.isDirectory()) files(rel, out);
    else if (/\.(md|m?js|tsx?|css|py)$/.test(e.name) && !isFixture(rel)) out.push(rel);
  }
  return out;
}

describe("BUG and RISK citations", () => {
  const { bugs, risks } = parseRegisters(readFileSync(resolve(ROOT, REGISTER), "utf8"));
  const known = new Set([...bugs, ...risks].map((r) => r.id));

  it("the register has ids to check against", () => {
    expect(known.has("BUG-001")).toBe(true);
    expect(known.has("RISK-04")).toBe(true);
  });

  it("every id cited in the docs and code exists in the register", () => {
    const missing = [];
    for (const f of [...files("docs"), "README.md", ...files("src"), ...files("scripts")]) {
      const text = readFileSync(resolve(ROOT, f), "utf8");
      for (const m of text.matchAll(/\b(BUG-\d{3}|RISK-\d{2})\b/g)) {
        if (!known.has(m[1])) missing.push(`${f}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

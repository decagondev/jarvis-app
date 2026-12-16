// Architecture boundaries from docs/ARCHITECTURE.md, enforced as tests so they cannot erode silently.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname);

type ImportRef = { file: string; specifier: string; typeOnly: boolean; line: number };

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** Static imports and re-exports, with whether the whole statement is type-only. */
function parseImports(source: string, file = "inline.ts"): ImportRef[] {
  const refs: ImportRef[] = [];
  const re = /^\s*(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
  for (const m of source.matchAll(re)) {
    const line = source.slice(0, m.index).split("\n").length;
    if (m[5]) {
      refs.push({ file, specifier: m[5], typeOnly: false, line });
      continue;
    }
    const clause = m[3] ?? "";
    // `import { type A, type B }` is type-only too.
    const inlineAllTypes =
      /^\{[^}]*\}$/.test(clause.trim()) &&
      clause
        .replace(/[{}\s]/g, "")
        .split(",")
        .filter(Boolean)
        .every((n) => n.startsWith("type"));
    refs.push({ file, specifier: m[4], typeOnly: Boolean(m[2]) || inlineAllTypes, line });
  }
  return refs;
}

function resolveTarget(file: string, specifier: string): string | null {
  if (specifier.startsWith("@shared/")) return path.join(SRC, "shared", specifier.slice(8));
  if (specifier.startsWith("@/")) return path.join(SRC, "client", specifier.slice(2));
  if (specifier.startsWith(".")) return path.resolve(path.dirname(file), specifier);
  return null; // package import
}

const layerOf = (p: string) => path.relative(SRC, p).split(path.sep)[0];

function importsFrom(layer: string) {
  return walk(path.join(SRC, layer))
    .filter((f) => !/\.test\.tsx?$/.test(f))
    .flatMap((f) => parseImports(readFileSync(f, "utf8"), f))
    .map((ref) => ({ ...ref, target: resolveTarget(ref.file, ref.specifier) }));
}

const describeRef = (r: ImportRef) => `${path.relative(SRC, r.file)}:${r.line} imports "${r.specifier}"`;

describe("import parser", () => {
  it("tells type-only imports from value imports", () => {
    const refs = parseImports(
      [
        'import type { AppType } from "../worker/index";',
        'import { type A, type B } from "./x";',
        'import { type A, b } from "./y";',
        'import app from "../worker/index";',
        'export { thing } from "./z";',
        'import "./side-effect.css";',
      ].join("\n"),
    );
    expect(refs.map((r) => [r.specifier, r.typeOnly])).toEqual([
      ["../worker/index", true],
      ["./x", true],
      ["./y", false],
      ["../worker/index", false],
      ["./z", false],
      ["./side-effect.css", false],
    ]);
  });
});

describe("architecture boundaries", () => {
  it("client code imports only types from the Worker", () => {
    const bad = importsFrom("client").filter((r) => r.target && layerOf(r.target) === "worker" && !r.typeOnly);
    expect(bad.map(describeRef)).toEqual([]);
  });

  it("shared code imports neither the Worker nor the client", () => {
    const bad = importsFrom("shared").filter((r) => r.target && ["worker", "client"].includes(layerOf(r.target)));
    expect(bad.map(describeRef)).toEqual([]);
  });

  it("client features never import a voice engine; engines arrive through VoiceEnginesProvider (S13)", () => {
    const engines = path.join(SRC, "client", "voice", "engines");
    const bad = importsFrom("client").filter(
      (r) => r.file.startsWith(path.join(SRC, "client", "features")) && r.target?.startsWith(engines) && !r.typeOnly,
    );
    expect(bad.map(describeRef)).toEqual([]);
  });

  it("the Worker never imports client code", () => {
    const bad = importsFrom("worker").filter((r) => r.target && layerOf(r.target) === "client");
    expect(bad.map(describeRef)).toEqual([]);
  });
});

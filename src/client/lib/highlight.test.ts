import { describe, expect, it } from "vitest";
import { LANGUAGE_IDS } from "../../shared/markdown/code-languages";
import { HIGHLIGHTED, highlightCode } from "./highlight";

const SAMPLES: Record<string, string> = {
  typescript: "const n: number = 1; // one\nexport function f(a: string) { return `${a}!`; }",
  tsx: 'export const A = () => <div className="x">{1}</div>;',
  javascript: "function add(a, b) { return a + b; } // sum",
  jsx: "const el = <p>{name}</p>;",
  python: 'def greet(name):\n    return f"hi {name}"  # comment',
  go: 'package main\nfunc main() { fmt.Println("hi") }',
  rust: 'fn main() { let x: i32 = 5; println!("{}", x); }',
  java: 'public class A { public static void main(String[] a) { System.out.println("hi"); } }',
  c: "#include <stdio.h>\nint main(void) { return 0; }",
  cpp: "#include <vector>\nint main() { std::vector<int> v; return 0; }",
  csharp: 'public class A { static void Main() { Console.WriteLine("hi"); } }',
  ruby: 'def hi(name)\n  puts "hi #{name}"\nend',
  php: '<?php\nfunction hi($n) { echo "hi"; }',
  swift: 'func hi(name: String) -> String { return "hi" }',
  kotlin: 'fun main() { val x = 1; println("hi") }',
  sql: "SELECT id, name FROM users WHERE id = 1; -- one",
  bash: 'for f in *.txt; do echo "$f"; done # loop',
  powershell: "Get-ChildItem -Path . | Where-Object { $_.Length -gt 0 } # files",
  json: '{ "a": 1, "b": [true, null] }',
  yaml: "name: jarvis\nitems:\n  - one # first",
  toml: '[package]\nname = "jarvis"\nversion = 1',
  html: '<!doctype html><p class="x">Hi</p>',
  xml: '<?xml version="1.0"?><a b="c">d</a>',
  css: ".a { color: red; } /* note */",
  scss: "$c: red;\n.a { .b { color: $c; } }",
  markdown: "# Title\n\nSome **bold** and `code`.",
  dockerfile: "FROM node:24\nRUN npm ci # install",
  diff: "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new",
  graphql: "query { user(id: 1) { name } }",
};

describe("syntax highlighting (S37)", () => {
  it("covers every language with a sample, and every highlighted id is a known language", () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([...HIGHLIGHTED].sort());
    for (const id of HIGHLIGHTED) expect(LANGUAGE_IDS).toContain(id);
    expect(HIGHLIGHTED.length).toBeGreaterThanOrEqual(25);
  });

  it.each(Object.entries(SAMPLES))("highlights %s into coloured tokens without changing the text", async (id, code) => {
    const lines = await highlightCode(code, id);
    expect(lines, id).not.toBeNull();
    expect(lines?.map((l) => l.map((t) => t.content).join("")).join("\n")).toBe(code);
    const colours = new Set(lines?.flat().map((t) => t.color));
    expect(colours.size, `${id} uses more than one colour`).toBeGreaterThan(1);
    for (const c of colours) if (c) expect(c).toMatch(/^var\(--shiki-[a-z-]+\)$/);
  });

  it("follows aliases and leaves unknown, plain and diagram languages alone", async () => {
    expect(await highlightCode("x = 1", "py")).not.toBeNull();
    expect(await highlightCode("ls", "sh")).not.toBeNull();
    expect(await highlightCode("ls", "ps1")).not.toBeNull();
    expect(await highlightCode("x", "cobol")).toBeNull();
    expect(await highlightCode("x", "")).toBeNull();
    expect(await highlightCode("hello", "text")).toBeNull();
    expect(await highlightCode("graph TD; A-->B", "mermaid")).toBeNull();
  });

  it("colours keywords, strings and comments with the theme's variables", async () => {
    const tokens = (await highlightCode('const s = "x"; // note', "ts"))?.flat() ?? [];
    const colourOf = (text: string) => tokens.find((t) => t.content.includes(text))?.color;
    expect(colourOf("const")).toBe("var(--shiki-token-keyword)");
    expect(colourOf("x")).toBe("var(--shiki-token-string-expression)");
    expect(colourOf("note")).toBe("var(--shiki-token-comment)");
  });

  it("resolves to null rather than throwing when highlighting fails", async () => {
    await expect(highlightCode(undefined as unknown as string, "ts")).resolves.toBeNull();
  });
});

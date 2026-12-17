import { describe, expect, it } from "vitest";
import { codeForSpeech, lastCodeBlock } from "./code-speech";

describe("codeForSpeech (S42)", () => {
  it("reads code a line at a time, saying the symbols that matter", () => {
    expect(codeForSpeech("def is_palindrome(s):\n    return s == s[::-1]", "python")).toEqual([
      "Here's the Python, line by line.",
      "def is underscore palindrome, open bracket, s, close bracket, colon.",
      "return s equals equals s, open square bracket, colon colon minus 1, close square bracket.",
    ]);
  });

  it("names common operators and skips blank lines and lone closing braces' noise", () => {
    expect(codeForSpeech("const add = (a, b) => a + b;\n\n}", "ts")).toEqual([
      "Here's the TypeScript, line by line.",
      "const add equals, open bracket, a comma b, close bracket, arrow, a plus b.",
      "close brace.",
    ]);
  });

  it("stops after a sensible length and says the rest is on screen", () => {
    const lines = codeForSpeech(Array.from({ length: 50 }, (_, i) => `x${i} = ${i}`).join("\n"), "");
    expect(lines).toHaveLength(1 + 30 + 1);
    expect(lines[0]).toBe("Here's the code, line by line.");
    expect(lines.at(-1)).toBe("The other 20 lines are on screen.");
  });

  it("finds the last code block in a reply, skipping diagrams", () => {
    const md = "A:\n```py\nprint(1)\n```\nB:\n```sql\nSELECT 1;\n```\n```mermaid\ngraph TD\n```";
    expect(lastCodeBlock(md)).toEqual({ lang: "sql", code: "SELECT 1;" });
    expect(lastCodeBlock("No code here.")).toBeNull();
  });
});

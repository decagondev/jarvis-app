import { describe, expect, it } from "vitest";
import { measure, PROMPTS, summarise, VARIANTS } from "./voice-style-eval.mjs";

describe("voice style eval (S40)", () => {
  it("asks ten prompts, as a typed turn and in each spoken style", () => {
    expect(PROMPTS).toHaveLength(10);
    expect(Object.keys(VARIANTS)).toEqual(["typed", "conversational", "brief"]);
    expect(VARIANTS.typed).not.toMatch(/spoken aloud/);
    expect(VARIANTS.conversational).toMatch(/spoken aloud/);
  });

  it("measures what a listener hears: spoken words, time, leftover symbols and notes pointing at the screen", () => {
    const m = measure("Sure, here you go.\n\n```py\nprint(1)\n```\n\nIt prints **one** :) \\o/");
    expect(m.screenNotes).toBe(1);
    expect(m.firstSentenceWords).toBe(4);
    expect(m.spokenWords).toBeGreaterThan(5);
    expect(m.spokenSeconds).toBe(Math.round((m.spokenWords / 160) * 60));
    expect(m.markdownSymbols).toBeGreaterThan(m.leftoverSymbols);
    // The backslash of the shrug survives into speech; the bold markers and fences do not.
    expect(m.leftoverSymbols).toBe(1);
  });

  it("counts nothing left over in plain sentences", () => {
    expect(measure("Canberra is the capital. It was chosen in 1908.")).toMatchObject({
      leftoverSymbols: 0,
      markdownSymbols: 0,
      screenNotes: 0,
      firstSentenceWords: 4,
    });
  });

  it("averages each measure to one decimal place", () => {
    expect(
      summarise([
        { a: 1, b: 2 },
        { a: 2, b: 2 },
        { a: 2, b: 3 },
      ]),
    ).toEqual({ a: 1.7, b: 2.3 });
  });
});

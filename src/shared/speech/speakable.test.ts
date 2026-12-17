import { describe, expect, it } from "vitest";
import { splitForSpeech, toSpeakable } from "./speakable";

describe("toSpeakable (S15)", () => {
  it("leaves plain prose alone, collapsing whitespace", () => {
    expect(toSpeakable("Hello there.   How are you?")).toBe("Hello there. How are you?");
    // A line break ends a phrase (S41), as it always did when streamed.
    expect(toSpeakable("Hello there.\nHow are you?")).toBe("Hello there. How are you?");
  });

  it("drops emphasis, heading and quote markers but keeps the words", () => {
    expect(toSpeakable("## The plan\n\n**Bold** and _italic_ and ~~gone~~ words.\n\n> A quote")).toBe(
      "The plan. Bold and italic and gone words. A quote.",
    );
  });

  it("replaces code blocks with a short spoken note and reads short inline code", () => {
    const md = "Run this:\n\n```ts\nconst x = 1;\nconsole.log(x);\n```\n\nThen call `render()` again.";
    expect(toSpeakable(md)).toBe("Run this: I've put the TypeScript on screen. Then call render again.");
  });

  it("speaks link text, image descriptions and says 'a link' for bare URLs", () => {
    expect(
      toSpeakable("See [the docs](https://example.com/docs) and ![a diagram](d.png), or https://example.com/x?y=1."),
    ).toBe("See the docs and a diagram, or a link.");
  });

  it("reads list items and table rows as separate phrases", () => {
    expect(toSpeakable("Steps:\n- Open settings\n- Pick a voice\n1. First\n2. Second")).toBe(
      "Steps: Open settings. Pick a voice. First. Second.",
    );
    expect(toSpeakable("| Name | Size |\n|---|---|\n| Groq | fast |")).toBe(
      "There's a table on screen with one row comparing size.",
    );
    // A line of pipes that isn't a table is still read.
    expect(toSpeakable("| a | b |\nplain")).toBe("a, b. plain.");
  });

  it("leaves out footnote markers and definitions (S41)", () => {
    expect(toSpeakable("Here is a plan[^plan]:\n\n1. Go\n\n[^plan]: From the docs.")).toBe("Here is a plan: Go.");
  });

  it("strips HTML tags and horizontal rules", () => {
    expect(toSpeakable("Line one<br>Line <b>two</b>\n\n---\n\nEnd")).toBe("Line one Line two. End.");
  });

  it("returns an empty string for nothing speakable", () => {
    expect(toSpeakable("```\n\n```")).toBe("I've put the code on screen.");
    expect(toSpeakable("   \n  ")).toBe("");
  });
});

describe("splitForSpeech (S15)", () => {
  it("splits at sentence ends and keeps each piece under the limit", () => {
    const text = "First sentence. Second one is here! Is this the third? Yes.";
    expect(splitForSpeech(text, 40)).toEqual(["First sentence. Second one is here!", "Is this the third? Yes."]);
  });

  it("breaks an over-long sentence at commas, then at spaces", () => {
    const long = `${"word ".repeat(30).trim()}.`;
    const parts = splitForSpeech(long, 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts.join(" ")).toBe(long);
    expect(splitForSpeech("one, two, three, four", 12)).toEqual(["one, two,", "three, four"]);
  });

  it("returns nothing for empty text", () => {
    expect(splitForSpeech("   ")).toEqual([]);
  });

  it("reads short maths, notes display maths and keeps prices (S39, S41)", () => {
    expect(toSpeakable("The area is $\\pi r^2$ for a circle.")).toBe("The area is pi r squared for a circle.");
    expect(toSpeakable("Einstein wrote:\n\n$$\nE = mc^2.\n$$\n\nThat's it.")).toBe(
      "Einstein wrote: There's a formula on screen. That's it.",
    );
    expect(toSpeakable("Inline \\(a+b\\) and \\[x\\] go.")).toBe("Inline a plus b and go.");
    expect(toSpeakable("It costs $5 and $10.")).toBe("It costs $5 and $10.");
  });

  it("reads a callout's marker as its label (S39)", () => {
    expect(toSpeakable("> [!WARNING]\n> Back up first.")).toBe("Warning. Back up first.");
  });
});

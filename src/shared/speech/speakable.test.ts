import { describe, expect, it } from "vitest";
import { splitForSpeech, toSpeakable } from "./speakable";

describe("toSpeakable (S15)", () => {
  it("leaves plain prose alone, collapsing whitespace", () => {
    expect(toSpeakable("Hello there.   How are\nyou?")).toBe("Hello there. How are you?");
  });

  it("drops emphasis, heading and quote markers but keeps the words", () => {
    expect(toSpeakable("## The plan\n\n**Bold** and _italic_ and ~~gone~~ words.\n\n> A quote")).toBe(
      "The plan. Bold and italic and gone words. A quote.",
    );
  });

  it("replaces code blocks with a short spoken note and keeps inline code words", () => {
    const md = "Run this:\n\n```ts\nconst x = 1;\nconsole.log(x);\n```\n\nThen call `render()` again.";
    expect(toSpeakable(md)).toBe("Run this: The code is on screen. Then call render() again.");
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
    expect(toSpeakable("| Name | Size |\n|---|---|\n| Groq | fast |")).toBe("Name, Size. Groq, fast.");
  });

  it("strips HTML tags and horizontal rules", () => {
    expect(toSpeakable("Line one<br>Line <b>two</b>\n\n---\n\nEnd")).toBe("Line one Line two. End.");
  });

  it("returns an empty string for nothing speakable", () => {
    expect(toSpeakable("```\ncode only\n```".replace(/code only/, ""))).toBe("The code is on screen.");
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

  it("leaves maths out of speech and keeps prices (S39)", () => {
    expect(toSpeakable("The area is $\\pi r^2$ for a circle.")).toBe("The area is for a circle.");
    expect(toSpeakable("Einstein wrote:\n\n$$\nE = mc^2.\n$$\n\nThat's it.")).toBe("Einstein wrote: That's it.");
    expect(toSpeakable("Inline \\(a+b\\) and \\[x\\] go.")).toBe("Inline and go.");
    expect(toSpeakable("It costs $5 and $10.")).toBe("It costs $5 and $10.");
  });

  it("reads a callout's marker as its label (S39)", () => {
    expect(toSpeakable("> [!WARNING]\n> Back up first.")).toBe("Warning. Back up first.");
  });
});

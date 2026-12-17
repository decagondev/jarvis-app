import { describe, expect, it } from "vitest";
import { SpeakingBudget } from "./speak-limit";

const span = (text: string, lineEnd = false) => ({ text, lineEnd });
const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("SpeakingBudget (S42)", () => {
  it("says everything with no limit", () => {
    const b = new SpeakingBudget("all", 1);
    for (let i = 0; i < 50; i++) expect(b.accept(span(words(20)))).toBe(true);
  });

  it("stops after the first paragraph, letting a short heading through", () => {
    const b = new SpeakingBudget("paragraph", 1);
    expect(b.accept(span("Showcase.", true))).toBe(true);
    expect(b.accept(span("Here is the gist of it all."))).toBe(true);
    expect(b.accept(span("It has two sentences.", true))).toBe(true);
    expect(b.accept(span("A second paragraph."))).toBe(false);
    expect(b.accept(span("And more."))).toBe(false);
  });

  it("stops after about 30 seconds, finishing the sentence that crosses it", () => {
    const b = new SpeakingBudget("30s", 1);
    // 160 words a minute: 80 words is 30 seconds.
    expect(b.accept(span(words(70)))).toBe(true);
    expect(b.accept(span(words(20)))).toBe(true);
    expect(b.accept(span(words(5)))).toBe(false);
  });

  it("allows more words at a faster speed", () => {
    const fast = new SpeakingBudget("30s", 1.5);
    expect(fast.accept(span(words(110)))).toBe(true);
    expect(fast.accept(span(words(5)))).toBe(true);
    const slow = new SpeakingBudget("30s", 0.75);
    expect(slow.accept(span(words(61)))).toBe(true);
    expect(slow.accept(span(words(5)))).toBe(false);
  });
});

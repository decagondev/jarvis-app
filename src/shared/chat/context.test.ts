import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../ports/chat";
import { recentMessagesStrategy, titleFrom } from "./context";

const msg = (role: "user" | "assistant", chars: number, tag = ""): ChatMessage => ({
  role,
  content: tag + "x".repeat(chars),
});

describe("recent-messages context strategy (S11)", () => {
  it("keeps everything when it fits", () => {
    const h = [msg("user", 10), msg("assistant", 10), msg("user", 10)];
    expect(recentMessagesStrategy.select(h, { contextWindowTokens: 1000, reserveTokens: 100 })).toEqual(h);
  });

  it("drops the oldest messages first and never starts on an assistant reply", () => {
    const h = [
      msg("user", 400, "u1"),
      msg("assistant", 400, "a1"),
      msg("user", 400, "u2"),
      msg("assistant", 400, "a2"),
      msg("user", 40, "u3"),
    ];
    const kept = recentMessagesStrategy.select(h, { contextWindowTokens: 350, reserveTokens: 100 });
    // 250 tokens: u3 (14) + a2 (104) + u2 (104) fit; a1 would not.
    expect(kept.map((m) => m.content.slice(0, 2))).toEqual(["u2", "a2", "u3"]);
    const tighter = recentMessagesStrategy.select(h, { contextWindowTokens: 220, reserveTokens: 100 });
    // 120 tokens: u3 + a2 fit, but the window may not start on a2, so only u3 is sent.
    expect(tighter.map((m) => m.content.slice(0, 2))).toEqual(["u3"]);
  });

  it("always keeps the latest user message, even when it alone exceeds the budget", () => {
    const h = [msg("user", 10), msg("assistant", 10), msg("user", 100_000)];
    expect(recentMessagesStrategy.select(h, { contextWindowTokens: 100, reserveTokens: 50 })).toEqual([h[2]]);
  });
});

describe("titleFrom (S11)", () => {
  it("uses the first message, collapsed and cut at a word boundary", () => {
    expect(titleFrom("  What is\n the weather? ")).toBe("What is the weather?");
    expect(titleFrom("Explain how photosynthesis works in desert plants that survive extreme heat and drought")).toBe(
      "Explain how photosynthesis works in desert plants that…",
    );
    expect(titleFrom("")).toBe("New conversation");
  });
});

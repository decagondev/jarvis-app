import { describe, expect, it } from "vitest";
import { DEFAULT_VOICE_STYLE, VOICE_STYLES, voiceGuidance, withVoiceGuidance } from "./voice-style";

describe("voice style (S40)", () => {
  it("offers conversational, brief and off, defaulting to conversational", () => {
    expect(VOICE_STYLES).toEqual(["conversational", "brief", "off"]);
    expect(DEFAULT_VOICE_STYLE).toBe("conversational");
  });

  it("asks a spoken reply to lead with the answer, keep sentences short and describe what it puts on screen", () => {
    const g = voiceGuidance("conversational");
    expect(g).toMatch(/spoken aloud/i);
    expect(g).toMatch(/lead with the answer/i);
    expect(g).toMatch(/short/i);
    expect(g).toMatch(/code, tables and links/i);
    expect(g).toMatch(/on screen/i);
  });

  it("asks for fewer sentences in the brief style", () => {
    expect(voiceGuidance("brief")).toMatch(/two or three sentences/i);
    expect(voiceGuidance("conversational")).not.toMatch(/two or three sentences/i);
  });

  it("adds nothing when the style is off", () => {
    expect(voiceGuidance("off")).toBe("");
  });

  it("follows the persona on spoken turns and never replaces it", () => {
    const system = withVoiceGuidance("You are Ada.", "conversational", true);
    expect(system.startsWith("You are Ada.\n\n")).toBe(true);
    expect(system.endsWith(voiceGuidance("conversational"))).toBe(true);
  });

  it("leaves typed turns unchanged", () => {
    expect(withVoiceGuidance("You are Ada.", "conversational", false)).toBe("You are Ada.");
    expect(withVoiceGuidance("You are Ada.", "brief", undefined)).toBe("You are Ada.");
  });

  it("leaves spoken turns unchanged when the style is off", () => {
    expect(withVoiceGuidance("You are Ada.", "off", true)).toBe("You are Ada.");
  });

  it("uses the default style when an assistant has none", () => {
    expect(withVoiceGuidance("P", null, true)).toBe(`P\n\n${voiceGuidance("conversational")}`);
  });
});

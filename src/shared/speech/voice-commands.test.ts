import { describe, expect, it } from "vitest";
import { voiceCommand } from "./voice-commands";

describe("voiceCommand (S42)", () => {
  it.each([
    ["Keep going", "continue"],
    ["keep going please.", "continue"],
    ["Jarvis, carry on", "continue"],
    ["Go on.", "continue"],
    ["Continue", "continue"],
    ["Tell me more", "continue"],
    ["Read the code", "read-code"],
    ["Read me the code, please", "read-code"],
    ["read out the code", "read-code"],
    ["Stop.", "stop"],
    ["Jarvis stop", "stop"],
    ["Stop talking", "stop"],
    ["That's enough", "stop"],
    ["Say that again", "repeat"],
    ["Can you say that again?", "repeat"],
    ["Repeat that", "repeat"],
    ["Pardon?", "repeat"],
  ])("%s → %s", (said, command) => {
    expect(voiceCommand(said)).toBe(command);
  });

  it.each([
    "How do I stop a running process?",
    "Keep going with the story about the dragon and the castle",
    "Read the code of conduct to me",
    "Repeat after me: hello",
    "Continue the list with three more animals",
    "",
    "   ",
  ])("leaves a real request alone: %s", (said) => {
    expect(voiceCommand(said)).toBeNull();
  });
});

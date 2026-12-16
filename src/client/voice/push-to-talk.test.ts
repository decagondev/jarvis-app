import { describe, expect, it } from "vitest";
import { IDLE, isActive, type PushToTalkEvent, type PushToTalkState, pushToTalk } from "./push-to-talk";

const run = (events: PushToTalkEvent[], from: PushToTalkState = IDLE) => events.reduce(pushToTalk, from);

describe("push-to-talk reducer (S13)", () => {
  it("press, speak, release and end delivers the joined final transcript", () => {
    const s = run([
      { type: "press" },
      { type: "mic-ready" },
      { type: "interim", text: "what's the" },
      { type: "final", text: "What's the weather" },
      { type: "interim", text: "in Leeds" },
      { type: "release" },
      { type: "final", text: " in Leeds? " },
      { type: "end" },
    ]);
    expect(s).toEqual({ status: "done", text: "What's the weather in Leeds?" });
  });

  it("shows interim words live and replaces them as the guess improves", () => {
    const s = run([
      { type: "press" },
      { type: "mic-ready" },
      { type: "interim", text: "hel" },
      { type: "interim", text: "hello" },
    ]);
    expect(s).toEqual({ status: "listening", final: "", interim: "hello" });
  });

  it("keeps interim words when the recogniser ends without a final result", () => {
    const s = run([
      { type: "press" },
      { type: "mic-ready" },
      { type: "interim", text: "turn it up" },
      { type: "release" },
      { type: "end" },
    ]);
    expect(s).toEqual({ status: "done", text: "turn it up" });
  });

  it("reports no-speech when nothing was heard", () => {
    expect(run([{ type: "press" }, { type: "mic-ready" }, { type: "release" }, { type: "end" }])).toEqual({
      status: "error",
      code: "no-speech",
    });
  });

  it("treats a release before the microphone opens as a tap and hints to hold", () => {
    expect(run([{ type: "press" }, { type: "release" }, { type: "mic-ready" }])).toEqual({
      status: "idle",
      hint: "hold",
    });
  });

  it("cancel discards what was heard", () => {
    const s = run([
      { type: "press" },
      { type: "mic-ready" },
      { type: "final", text: "never mind" },
      { type: "cancel" },
      { type: "end" },
    ]);
    expect(s).toEqual(IDLE);
  });

  it("an error stays until the next press, which starts again", () => {
    const failed = run([{ type: "press" }, { type: "error", code: "not-allowed" }]);
    expect(failed).toEqual({ status: "error", code: "not-allowed" });
    expect(run([{ type: "end" }, { type: "release" }], failed)).toEqual(failed);
    expect(pushToTalk(failed, { type: "press" })).toEqual({ status: "starting", released: false });
  });

  it("ignores a second press while active and events that do not apply", () => {
    const listening = run([{ type: "press" }, { type: "mic-ready" }]);
    expect(pushToTalk(listening, { type: "press" })).toBe(listening);
    expect(pushToTalk(IDLE, { type: "release" })).toBe(IDLE);
    expect(pushToTalk(IDLE, { type: "final", text: "x" })).toBe(IDLE);
    expect(pushToTalk(IDLE, { type: "error", code: "failed" })).toBe(IDLE);
  });

  it("isActive is true only while the microphone is open or opening", () => {
    expect(isActive(IDLE)).toBe(false);
    expect(isActive(run([{ type: "press" }]))).toBe(true);
    expect(isActive(run([{ type: "press" }, { type: "mic-ready" }, { type: "release" }]))).toBe(true);
    expect(isActive({ status: "done", text: "x" })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { SESSION_IDLE, type VoiceSessionEvent, type VoiceSessionState, voiceSession } from "./voice-session";

const run = (events: VoiceSessionEvent[], from: VoiceSessionState = SESSION_IDLE) => events.reduce(voiceSession, from);

const listening: VoiceSessionState = { phase: "listening" };
const transcribing: VoiceSessionState = { phase: "transcribing" };
const thinking: VoiceSessionState = { phase: "thinking", said: "Hi", replyDone: false };
const thinkingDone: VoiceSessionState = { phase: "thinking", said: "Hi", replyDone: true };
const speaking: VoiceSessionState = { phase: "speaking", said: "Hi", sentence: "Hello." };
const error: VoiceSessionState = { phase: "error", message: "No mic" };
const ALL: VoiceSessionState[] = [SESSION_IDLE, listening, transcribing, thinking, thinkingDone, speaking, error];

describe("voiceSession reducer (S18)", () => {
  it("runs a full spoken turn: idle → listening → transcribing → thinking → speaking → idle", () => {
    const states: string[] = [];
    let s = SESSION_IDLE;
    for (const e of [
      { type: "listen" },
      { type: "release" },
      { type: "transcribed" },
      { type: "turn", text: "What time is it?" },
      { type: "speech", sentence: "It is noon." },
      { type: "speech", sentence: "Anything else?" },
      { type: "reply-end", speaking: true },
      { type: "quiet" },
    ] as VoiceSessionEvent[]) {
      s = voiceSession(s, e);
      states.push(s.phase);
    }
    expect(states).toEqual([
      "listening",
      "transcribing",
      "idle",
      "thinking",
      "speaking",
      "speaking",
      "speaking",
      "idle",
    ]);
  });

  it("speaking keeps what was said and shows the current sentence", () => {
    expect(
      run([
        { type: "turn", text: "Hi" },
        { type: "speech", sentence: "One." },
        { type: "speech", sentence: "Two." },
      ]),
    ).toEqual({
      phase: "speaking",
      said: "Hi",
      sentence: "Two.",
    });
  });

  it("listen: from every state (interrupting thinking or speaking), and stays put while listening", () => {
    for (const s of ALL) expect(voiceSession(s, { type: "listen" })).toEqual(listening);
    expect(voiceSession(listening, { type: "listen" })).toBe(listening);
  });

  it("release: only while listening", () => {
    for (const s of ALL) expect(voiceSession(s, { type: "release" })).toEqual(s === listening ? transcribing : s);
  });

  it("transcribed: back to idle from listening or transcribing; ignored elsewhere", () => {
    for (const s of ALL)
      expect(voiceSession(s, { type: "transcribed" })).toEqual(
        s === listening || s === transcribing ? SESSION_IDLE : s,
      );
  });

  it("turn: a sent message always starts thinking", () => {
    for (const s of ALL)
      expect(voiceSession(s, { type: "turn", text: "Yo" })).toEqual({
        phase: "thinking",
        said: "Yo",
        replyDone: false,
      });
  });

  it("speech: starts or continues speaking, but never over the user talking", () => {
    expect(voiceSession(SESSION_IDLE, { type: "speech", sentence: "A." })).toEqual({
      phase: "speaking",
      said: "",
      sentence: "A.",
    });
    expect(voiceSession(error, { type: "speech", sentence: "A." })).toEqual({
      phase: "speaking",
      said: "",
      sentence: "A.",
    });
    expect(voiceSession(thinkingDone, { type: "speech", sentence: "A." })).toEqual({
      phase: "speaking",
      said: "Hi",
      sentence: "A.",
    });
    expect(voiceSession(listening, { type: "speech", sentence: "A." })).toBe(listening);
    expect(voiceSession(transcribing, { type: "speech", sentence: "A." })).toBe(transcribing);
  });

  it("quiet: ends speaking, or a finished reply whose speech never started; otherwise ignored", () => {
    for (const s of ALL)
      expect(voiceSession(s, { type: "quiet" })).toEqual(s === speaking || s === thinkingDone ? SESSION_IDLE : s);
  });

  it("reply-end: idle when nothing will be read, still thinking until speech when it will", () => {
    expect(voiceSession(thinking, { type: "reply-end", speaking: false })).toEqual(SESSION_IDLE);
    expect(voiceSession(thinking, { type: "reply-end", speaking: true })).toEqual(thinkingDone);
    for (const s of ALL.filter((x) => x.phase !== "thinking"))
      expect(voiceSession(s, { type: "reply-end", speaking: false })).toBe(s);
  });

  it("cancel: back to idle from any active phase; an error stays until dismissed", () => {
    for (const s of ALL)
      expect(voiceSession(s, { type: "cancel" })).toEqual(s === error || s === SESSION_IDLE ? s : SESSION_IDLE);
  });

  it("fail and dismiss", () => {
    for (const s of ALL)
      expect(voiceSession(s, { type: "fail", message: "Oops" })).toEqual({ phase: "error", message: "Oops" });
    for (const s of ALL) expect(voiceSession(s, { type: "dismiss" })).toEqual(s === error ? SESSION_IDLE : s);
  });
});

describe("barge-in (S20)", () => {
  it("interrupt from every state: only thinking or speaking hands the floor to the user", () => {
    const after = ALL.map((s) => voiceSession(s, { type: "interrupt" }));
    expect(after.map((s) => s.phase)).toEqual([
      "idle", // nothing to interrupt
      "listening",
      "transcribing",
      "listening",
      "listening",
      "listening",
      "error",
    ]);
    // States with nothing to interrupt are returned unchanged (no re-render).
    expect(after[0]).toBe(SESSION_IDLE);
    expect(after[1]).toBe(listening);
    expect(after[2]).toBe(transcribing);
    expect(after[6]).toBe(error);
  });

  it("speech still playing after the interrupt can't take the floor back, and the next turn runs normally", () => {
    const s = run(
      [
        { type: "interrupt" },
        { type: "speech", sentence: "Late sentence." },
        { type: "quiet" },
        { type: "reply-end", speaking: false },
      ],
      speaking,
    );
    expect(s).toEqual({ phase: "listening" });
    expect(run([{ type: "release" }, { type: "transcribed" }, { type: "turn", text: "Stop" }], s)).toEqual({
      phase: "thinking",
      said: "Stop",
      replyDone: false,
    });
  });
});

describe("voice commands in the session (S42)", () => {
  it("a command that speaks is a turn: thinking, then speaking, then idle when quiet, and barge-in still interrupts it", () => {
    const heard = run([{ type: "listen" }, { type: "release" }, { type: "transcribed" }]);
    const started = run(
      [
        { type: "turn", text: "Keep going" },
        { type: "reply-end", speaking: true },
      ],
      heard,
    );
    expect(started).toEqual({ phase: "thinking", said: "Keep going", replyDone: true });
    const talking = run([{ type: "speech", sentence: "More detail." }], started);
    expect(talking).toEqual({ phase: "speaking", said: "Keep going", sentence: "More detail." });
    expect(run([{ type: "interrupt" }], talking)).toEqual({ phase: "listening" });
    expect(run([{ type: "quiet" }], talking)).toEqual(SESSION_IDLE);
  });

  it("a command that says nothing (stop) ends at once", () => {
    expect(
      run([
        { type: "turn", text: "Stop" },
        { type: "reply-end", speaking: false },
      ]),
    ).toEqual(SESSION_IDLE);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { SpeechToTextEngine, SpeechToTextHandlers } from "./ports";
import { VoiceError } from "./ports";
import { VoiceSessionController } from "./session-controller";

/** A controller over fake ports: the test speaks through `h`. */
function setup(opts: { deny?: VoiceError; noEngine?: boolean } = {}) {
  let h: SpeechToTextHandlers | null = null;
  const recorder = {
    isSupported: () => true,
    start: vi.fn(async (o: { onLevel?: (l: number) => void }) => {
      if (opts.deny) throw opts.deny;
      o.onLevel?.(0.4);
    }),
    stop: vi.fn(async () => null),
  };
  const stt = { stop: vi.fn(() => h?.onEnd()), abort: vi.fn() };
  const engine: SpeechToTextEngine = {
    id: "fake",
    label: "fake",
    isSupported: () => true,
    start: vi.fn((_o, handlers) => {
      h = handlers;
      return stt;
    }),
  };
  const onTranscript = vi.fn();
  const onPress = vi.fn();
  const stopReply = vi.fn();
  const c = new VoiceSessionController({
    recorder,
    choice: opts.noEngine ? { engine: null, reason: "No recognition here." } : { engine },
    onTranscript,
    onPress,
    stopReply,
  });
  const phases: string[] = [];
  c.subscribe(() => {
    const p = c.getSnapshot().session.phase;
    if (phases.at(-1) !== p) phases.push(p);
  });
  return { c, recorder, stt, engine, onTranscript, onPress, stopReply, phases, h: () => h as SpeechToTextHandlers };
}

describe("VoiceSessionController (S18)", () => {
  it("drives a spoken turn through the ports and the session phases", async () => {
    const t = setup();
    await t.c.press();
    expect(t.onPress).toHaveBeenCalled();
    expect(t.c.getSnapshot().level).toBe(0.4);
    t.h().onFinal("What time is it?");
    t.c.release();
    expect(t.stt.stop).toHaveBeenCalled();
    expect(t.onTranscript).toHaveBeenCalledWith("What time is it?");
    expect(t.recorder.stop).toHaveBeenCalled();
    expect(t.c.getSnapshot().level).toBe(0);
    t.c.turnStarted("What time is it?");
    t.c.speechStarted("It is noon.");
    expect(t.c.getSnapshot().session).toEqual({ phase: "speaking", said: "What time is it?", sentence: "It is noon." });
    t.c.replyEnded(true);
    t.c.speechEnded();
    expect(t.phases).toEqual(["listening", "transcribing", "idle", "thinking", "speaking", "idle"]);
  });

  it("a typed turn that won't be spoken goes back to idle when the reply ends", () => {
    const t = setup();
    t.c.turnStarted("Hi");
    t.c.replyEnded(false);
    expect(t.phases).toEqual(["thinking", "idle"]);
  });

  it("Escape (cancelTurn) closes the microphone while listening, and stops the reply while thinking or speaking", async () => {
    const t = setup();
    await t.c.press();
    t.c.cancelTurn();
    expect(t.stt.abort).toHaveBeenCalled();
    expect(t.c.getSnapshot().session.phase).toBe("idle");
    expect(t.stopReply).not.toHaveBeenCalled();
    t.c.turnStarted("Hi");
    t.c.cancelTurn();
    expect(t.stopReply).toHaveBeenCalledTimes(1);
    t.c.speechStarted("Hello.");
    t.c.cancelTurn();
    expect(t.stopReply).toHaveBeenCalledTimes(2);
    expect(t.c.getSnapshot().session.phase).toBe("idle");
    t.c.cancelTurn();
    expect(t.stopReply).toHaveBeenCalledTimes(2);
  });

  it("starting to talk while Jarvis speaks interrupts it", async () => {
    const t = setup();
    t.c.turnStarted("Hi");
    t.c.speechStarted("Hello.");
    await t.c.press();
    expect(t.onPress).toHaveBeenCalled();
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    // Speech reported while the user has the floor doesn't take it back.
    t.c.speechStarted("More.");
    expect(t.c.getSnapshot().session.phase).toBe("listening");
  });

  it("a refused microphone shows an error until dismissed; silence is an error too", async () => {
    const t = setup({ deny: new VoiceError("not-allowed") });
    await t.c.press();
    expect(t.c.getSnapshot().session).toMatchObject({ phase: "error" });
    t.c.dismiss();
    expect(t.c.getSnapshot().session.phase).toBe("idle");
    const u = setup();
    await u.c.press();
    u.c.release();
    expect(u.onTranscript).not.toHaveBeenCalled();
    expect(u.c.getSnapshot().session.phase).toBe("error");
  });

  it("a tap (released before the microphone opened) returns to idle and hints to hold", async () => {
    const t = setup();
    const pressing = t.c.press();
    t.c.release();
    await pressing;
    expect(t.c.getSnapshot().ptt).toEqual({ status: "idle", hint: "hold" });
    expect(t.c.getSnapshot().session.phase).toBe("idle");
    expect(t.engine.start).not.toHaveBeenCalled();
  });

  it("without an engine, pressing explains why and touches no port", async () => {
    const t = setup({ noEngine: true });
    await t.c.press();
    expect(t.c.getSnapshot().explained).toBe(true);
    expect(t.c.unavailableReason).toBe("No recognition here.");
    expect(t.recorder.start).not.toHaveBeenCalled();
  });
});

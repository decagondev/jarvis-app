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

import type { VoiceActivityDetector, VoiceActivityHandlers } from "./ports";
import { NO_SPEECH_RESET_MS } from "./session-controller";

/** A hands-free controller: a fake detector the test drives, and an STT engine that returns what was "said". */
function handsFree(opts: { failFirst?: boolean; noDetector?: boolean } = {}) {
  let vadH: VoiceActivityHandlers | null = null;
  let sttH: SpeechToTextHandlers | null = null;
  const recorder = {
    isSupported: () => true,
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => null),
    stream: () => ({}) as MediaStream,
  };
  const engine: SpeechToTextEngine = {
    id: "fake",
    label: "fake",
    isSupported: () => true,
    start: vi.fn((_o, h) => {
      sttH = h;
      return { stop: () => h.onEnd(), abort: () => h.onEnd() };
    }),
  };
  const vadStop = vi.fn();
  const good: VoiceActivityDetector = {
    id: "good",
    label: "loudness",
    isSupported: () => true,
    start: vi.fn(async (_i, h) => {
      vadH = h;
      return { level: vi.fn(), stop: vadStop };
    }),
  };
  const broken: VoiceActivityDetector = {
    id: "broken",
    label: "Silero",
    isSupported: () => true,
    start: vi.fn(async () => {
      throw new VoiceError("failed");
    }),
  };
  const onTranscript = vi.fn();
  const c = new VoiceSessionController({
    recorder,
    choice: { engine },
    onTranscript,
    vad: opts.noDetector ? [broken] : opts.failFirst ? [broken, good] : [good],
    silenceMs: 700,
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    c,
    recorder,
    engine,
    good,
    vadStop,
    onTranscript,
    settle,
    say: async (text: string) => {
      vadH?.onSpeechStart();
      sttH?.onFinal(text);
      vadH?.onSpeechEnd();
      await settle();
    },
    sttH: () => sttH as SpeechToTextHandlers,
    vadH: () => vadH as VoiceActivityHandlers,
  };
}

describe("hands-free (S19)", () => {
  it("listens at once, sends what is said at the pause, and listens again only once Jarvis is quiet", async () => {
    const t = handsFree();
    // Like the composer: a transcript is sent at once, which starts the turn.
    t.c.configure({
      onTranscript: (text) => {
        t.onTranscript(text);
        t.c.turnStarted(text);
      },
    });
    t.c.setHandsFree(true);
    await t.settle();
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    expect(t.c.getSnapshot().detector).toBe("loudness");
    expect(t.good.start).toHaveBeenCalledWith({ stream: expect.anything(), silenceMs: 700 }, expect.anything());
    await t.say("What's the weather?");
    expect(t.onTranscript).toHaveBeenCalledWith("What's the weather?");
    expect(t.vadStop).toHaveBeenCalled();
    // Jarvis answers: the microphone stays closed meanwhile.
    t.c.speechStarted("Sunny.");
    await t.settle();
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    t.c.replyEnded(true);
    t.c.speechEnded();
    await t.settle();
    expect(t.recorder.start).toHaveBeenCalledTimes(2);
    expect(t.c.getSnapshot().session.phase).toBe("listening");
  });

  it("speech end before any speech is ignored, and letting go of a button doesn't end the turn", async () => {
    const t = handsFree();
    t.c.setHandsFree(true);
    await t.settle();
    t.vadH().onSpeechEnd();
    t.c.release();
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    t.vadH().onSpeechStart();
    expect(t.c.getSnapshot().hearing).toBe(true);
  });

  it("hearing nothing listens again quietly; a refused microphone leaves hands-free with the reason", async () => {
    const t = handsFree();
    t.c.setHandsFree(true);
    await t.settle();
    t.sttH().onError(new VoiceError("no-speech"));
    t.sttH().onEnd();
    await t.settle();
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    expect(t.recorder.start).toHaveBeenCalledTimes(2);
    t.sttH().onError(new VoiceError("not-allowed"));
    t.sttH().onEnd();
    await t.settle();
    expect(t.c.getSnapshot().handsFree).toBe(false);
    expect(t.c.getSnapshot().session.phase).toBe("error");
  });

  it("falls back to the next detector when the first can't load, and gives up cleanly with none", async () => {
    const t = handsFree({ failFirst: true });
    t.c.setHandsFree(true);
    await t.settle();
    expect(t.c.getSnapshot().detector).toBe("loudness");
    const u = handsFree({ noDetector: true });
    u.c.setHandsFree(true);
    await u.settle();
    expect(u.c.getSnapshot().handsFree).toBe(false);
    expect(u.c.getSnapshot().session).toMatchObject({ phase: "error" });
    expect(u.recorder.stop).toHaveBeenCalled();
  });

  it("Escape while listening leaves hands-free and closes the microphone; turning it off does too", async () => {
    const t = handsFree();
    t.c.setHandsFree(true);
    await t.settle();
    t.c.cancelTurn();
    await t.settle();
    expect(t.c.getSnapshot().handsFree).toBe(false);
    expect(t.c.getSnapshot().session.phase).toBe("idle");
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    t.c.setHandsFree(true);
    await t.settle();
    t.c.setHandsFree(false);
    await t.settle();
    expect(t.recorder.stop).toHaveBeenCalledTimes(2);
    expect(t.c.getSnapshot().session.phase).toBe("idle");
  });

  it("after 30 seconds without speech it starts afresh, dropping the silent recording", async () => {
    vi.useFakeTimers();
    try {
      const t = handsFree();
      t.c.setHandsFree(true);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(NO_SPEECH_RESET_MS);
      expect(t.recorder.stop).toHaveBeenCalledTimes(1);
      expect(t.recorder.start).toHaveBeenCalledTimes(2);
      expect(t.onTranscript).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

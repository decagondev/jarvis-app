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
import { BARGE_IN_MIN_MS, NO_SPEECH_RESET_MS } from "./session-controller";

/** A hands-free controller: a fake detector the test drives, and an STT engine that returns what was "said". */
function handsFree(opts: { failFirst?: boolean; noDetector?: boolean; bargeIn?: boolean } = {}) {
  let vadH: VoiceActivityHandlers | null = null;
  let sttH: SpeechToTextHandlers | null = null;
  const recorder = {
    isSupported: () => true,
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => null),
    stream: () => ({}) as MediaStream,
    restart: vi.fn(),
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
  const onBargeIn = vi.fn();
  const c = new VoiceSessionController({
    recorder,
    choice: { engine },
    onTranscript,
    vad: opts.noDetector ? [broken] : opts.failFirst ? [broken, good] : [good],
    silenceMs: 700,
    bargeIn: opts.bargeIn,
    onBargeIn,
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    c,
    recorder,
    engine,
    good,
    vadStop,
    onTranscript,
    onBargeIn,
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

describe("barge-in (S20)", () => {
  /** Hands-free with barge-in on, one turn sent and Jarvis now speaking its reply. */
  async function speakingTurn(bargeIn = true) {
    const t = handsFree({ bargeIn });
    t.c.configure({
      onTranscript: (text) => {
        t.onTranscript(text);
        t.c.turnStarted(text);
      },
    });
    t.c.setHandsFree(true);
    await vi.advanceTimersByTimeAsync(0);
    t.vadH().onSpeechStart();
    t.sttH().onFinal("Tell me a story");
    t.vadH().onSpeechEnd();
    await vi.advanceTimersByTimeAsync(0);
    t.c.speechStarted("Once upon a time.");
    await vi.advanceTimersByTimeAsync(0);
    return t;
  }

  it("while Jarvis speaks the microphone only listens for speech: no speech-to-text, nothing sent", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      expect(t.recorder.start).toHaveBeenCalledTimes(2);
      expect(t.engine.start).toHaveBeenCalledTimes(1); // only the first turn's
      expect(t.c.getSnapshot().session.phase).toBe("speaking");
      expect(t.c.getSnapshot().ptt.status).toBe("idle");
      expect(t.c.getSnapshot().monitoring).toBe(true); // shown as "Mic on"
    } finally {
      vi.useRealTimers();
    }
  });

  it("talking over Jarvis for the minimum time stops it and listens, and the pause sends what was said", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      t.vadH().onSpeechStart();
      expect(t.recorder.restart).toHaveBeenCalledTimes(1); // Jarvis's voice is dropped from the recording
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS - 1);
      expect(t.onBargeIn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(t.onBargeIn).toHaveBeenCalledTimes(1);
      expect(t.c.getSnapshot().session.phase).toBe("listening");
      expect(t.c.getSnapshot().hearing).toBe(true);
      expect(t.engine.start).toHaveBeenCalledTimes(2);
      expect(t.recorder.start).toHaveBeenCalledTimes(2); // the open microphone carries on: no gap
      t.c.release(); // a button let go doesn't end a hands-free turn
      expect(t.c.getSnapshot().session.phase).toBe("listening");
      t.sttH().onFinal("Actually, a joke");
      t.vadH().onSpeechEnd();
      await vi.advanceTimersByTimeAsync(0);
      expect(t.onTranscript).toHaveBeenLastCalledWith("Actually, a joke");
      expect(t.c.getSnapshot().session).toEqual({ phase: "thinking", said: "Actually, a joke", replyDone: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a sound shorter than the minimum doesn't interrupt (Jarvis's own voice, a cough)", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      t.vadH().onSpeechStart();
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS / 2);
      t.vadH().onSpeechEnd();
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS * 3);
      expect(t.onBargeIn).not.toHaveBeenCalled();
      expect(t.c.getSnapshot().session.phase).toBe("speaking");
      expect(t.engine.start).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("when Jarvis finishes uninterrupted, the listening-only microphone closes and a normal turn starts", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      t.c.replyEnded(true);
      t.c.speechEnded();
      await vi.advanceTimersByTimeAsync(0);
      expect(t.recorder.stop).toHaveBeenCalled();
      expect(t.recorder.start).toHaveBeenCalledTimes(3);
      expect(t.engine.start).toHaveBeenCalledTimes(2);
      expect(t.c.getSnapshot().session.phase).toBe("listening");
      expect(t.onBargeIn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("speech that started before Jarvis went quiet doesn't interrupt the next turn", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      t.vadH().onSpeechStart();
      t.c.speechEnded(); // Jarvis finished inside the guard window
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS);
      expect(t.onBargeIn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("without barge-in, or with hands-free off, the microphone stays closed while Jarvis speaks", async () => {
    vi.useFakeTimers();
    try {
      const off = await speakingTurn(false);
      expect(off.recorder.start).toHaveBeenCalledTimes(1);
      const t = await speakingTurn();
      t.c.setHandsFree(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(t.recorder.stop).toHaveBeenCalled();
      t.vadH().onSpeechStart();
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS);
      expect(t.onBargeIn).not.toHaveBeenCalled();
      expect(t.c.getSnapshot().session.phase).toBe("speaking");
    } finally {
      vi.useRealTimers();
    }
  });

  it("holding the button while Jarvis speaks takes the microphone over from barge-in", async () => {
    vi.useFakeTimers();
    try {
      const t = await speakingTurn();
      void t.c.press();
      await vi.advanceTimersByTimeAsync(0);
      expect(t.c.getSnapshot().session.phase).toBe("listening");
      expect(t.engine.start).toHaveBeenCalledTimes(2);
      t.vadH().onSpeechStart(); // the old listening-only detector is gone
      await vi.advanceTimersByTimeAsync(BARGE_IN_MIN_MS);
      expect(t.onBargeIn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("wake word (S21)", () => {
  function withWake(opts: { fail?: boolean } = {}) {
    const t = handsFree();
    let onWake: (() => void) | null = null;
    const wakeStop = vi.fn();
    const wake = {
      id: "wake",
      label: "Hey Jarvis",
      isSupported: () => true,
      start: vi.fn(async (_i: { stream: MediaStream | null; sensitivity: number }, h: { onWake(): void }) => {
        if (opts.fail) throw new VoiceError("failed");
        onWake = h.onWake;
        return { stop: wakeStop };
      }),
    };
    const earcon = vi.fn();
    t.c.configure({
      wake,
      wakeSensitivity: 0.7,
      onWake: earcon,
      onTranscript: (text) => {
        t.onTranscript(text);
        t.c.turnStarted(text);
      },
    });
    return { ...t, wake, wakeStop, earcon, fire: () => onWake?.() };
  }

  it("waits for the wake word with nothing recorded or recognised, then runs a hands-free turn", async () => {
    const t = withWake();
    t.c.setHandsFree(true);
    await t.settle();
    expect(t.recorder.start).toHaveBeenCalledWith(expect.objectContaining({ record: false }));
    expect(t.wake.start).toHaveBeenCalledWith({ stream: expect.anything(), sensitivity: 0.7 }, expect.anything());
    expect(t.engine.start).not.toHaveBeenCalled(); // privacy: no speech-to-text before the wake word
    expect(t.recorder.restart).not.toHaveBeenCalled();
    expect(t.c.getSnapshot()).toMatchObject({ waiting: true, detector: "Hey Jarvis" });
    expect(t.c.getSnapshot().session.phase).toBe("idle");

    t.fire();
    await t.settle();
    expect(t.earcon).toHaveBeenCalledTimes(1);
    expect(t.wakeStop).toHaveBeenCalled();
    expect(t.recorder.restart).toHaveBeenCalledTimes(1);
    expect(t.engine.start).toHaveBeenCalledTimes(1);
    expect(t.c.getSnapshot()).toMatchObject({ waiting: false, detector: "loudness" });
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    await t.say("What's the time?");
    expect(t.onTranscript).toHaveBeenCalledWith("What's the time?");

    // Jarvis answers; once it is quiet, hands-free waits for the wake word again (not listening straight away).
    t.c.replyEnded(false);
    await t.settle();
    expect(t.wake.start).toHaveBeenCalledTimes(2);
    expect(t.engine.start).toHaveBeenCalledTimes(1);
    expect(t.c.getSnapshot().waiting).toBe(true);
  });

  it("Escape or turning hands-free off while waiting stops the detector and closes the microphone", async () => {
    const t = withWake();
    t.c.setHandsFree(true);
    await t.settle();
    t.c.cancelTurn();
    await t.settle();
    expect(t.wakeStop).toHaveBeenCalledTimes(1);
    expect(t.recorder.stop).toHaveBeenCalledTimes(1);
    expect(t.c.getSnapshot()).toMatchObject({ handsFree: false, waiting: false });
    t.fire(); // a late wake from the stopped detector is ignored
    await t.settle();
    expect(t.engine.start).not.toHaveBeenCalled();
    expect(t.earcon).not.toHaveBeenCalled();

    t.c.setHandsFree(true);
    await t.settle();
    t.c.setHandsFree(false);
    await t.settle();
    expect(t.wakeStop).toHaveBeenCalledTimes(2);
    expect(t.recorder.stop).toHaveBeenCalledTimes(2);
  });

  it("holding the button while waiting talks at once on the open microphone, then waiting resumes", async () => {
    const t = withWake();
    t.c.setHandsFree(true);
    await t.settle();
    void t.c.press();
    await t.settle();
    expect(t.wakeStop).toHaveBeenCalledTimes(1);
    expect(t.recorder.restart).toHaveBeenCalledTimes(1);
    expect(t.c.getSnapshot()).toMatchObject({ waiting: false });
    expect(t.c.getSnapshot().session.phase).toBe("listening");
    t.sttH().onFinal("Quick one");
    t.c.release(); // a held button ends its own turn, even in hands-free
    await t.settle();
    expect(t.onTranscript).toHaveBeenCalledWith("Quick one");
    t.c.replyEnded(false);
    await t.settle();
    expect(t.c.getSnapshot().waiting).toBe(true);
    expect(t.wake.start).toHaveBeenCalledTimes(2);
  });

  it("a detector that can't start leaves hands-free with the reason and the microphone closed", async () => {
    const t = withWake({ fail: true });
    t.c.setHandsFree(true);
    await t.settle();
    expect(t.c.getSnapshot().handsFree).toBe(false);
    expect(t.c.getSnapshot().session).toEqual({ phase: "error", message: "The wake word detector couldn't start." });
    expect(t.recorder.stop).toHaveBeenCalled();
    expect(t.engine.start).not.toHaveBeenCalled();
  });
});

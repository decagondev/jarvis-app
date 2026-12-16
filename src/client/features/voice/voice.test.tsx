// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpeechToTextEngine, SpeechToTextHandlers, VoiceEngines } from "../../voice/ports";
import { VoiceError } from "../../voice/ports";
import { VoiceEnginesProvider } from "../../voice/VoiceEnginesContext";
import { Composer } from "../chat/Composer";
import { DEFAULT_VOICE_PREFS } from "./prefs";

afterEach(cleanup);

/** Fake engines: the test speaks through `say`, and can refuse the microphone. */
function fakeVoice(opts: { deny?: VoiceError; sttSupported?: boolean } = {}) {
  let h: SpeechToTextHandlers | null = null;
  const recorder = {
    isSupported: () => true,
    start: vi.fn(async () => {
      if (opts.deny) throw opts.deny;
    }),
    stop: vi.fn(async () => null),
  };
  const session = {
    stop: vi.fn(() => h?.onEnd()),
    abort: vi.fn(() => h?.onEnd()),
  };
  const engine: SpeechToTextEngine = {
    id: "fake",
    label: "Fake",
    isSupported: () => opts.sttSupported ?? true,
    start: vi.fn((_o, handlers) => {
      h = handlers;
      return session;
    }),
  };
  const engines: VoiceEngines = { recorder, speechToText: [engine], textToSpeech: [] };
  const say = (interim: string, final?: string) =>
    act(() => {
      if (final) h?.onFinal(final);
      if (interim) h?.onInterim(interim);
    });
  return { engines, recorder, engine, session, say };
}

function renderComposer(
  engines: VoiceEngines,
  props: { autoSend?: boolean; streaming?: boolean; voice?: Partial<typeof DEFAULT_VOICE_PREFS> } = {},
) {
  const onSend = vi.fn();
  render(
    <VoiceEnginesProvider engines={engines}>
      <main>
        <Composer
          streaming={props.streaming ?? false}
          onSend={onSend}
          onStop={vi.fn()}
          voice={{ ...DEFAULT_VOICE_PREFS, autoSend: props.autoSend ?? true, ...props.voice }}
        />
      </main>
    </VoiceEnginesProvider>,
  );
  return { onSend, mic: screen.getByRole("button", { name: "Hold to talk" }), status: screen.getByRole("status") };
}

const hold = async (mic: HTMLElement) => {
  await act(async () => {
    fireEvent.pointerDown(mic, { button: 0, pointerId: 1 });
  });
};
const letGo = async (mic: HTMLElement) => {
  await act(async () => {
    fireEvent.pointerUp(mic, { pointerId: 1 });
  });
};

describe("push-to-talk in the composer (S13)", () => {
  it("holding shows interim words live; letting go sends the transcript", async () => {
    const v = fakeVoice();
    const { onSend, mic, status } = renderComposer(v.engines);
    await hold(mic);
    expect(mic.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toBe("Listening. Let go to send.");
    await v.say("what's the wea");
    expect(screen.getByText("what's the wea")).toBeTruthy();
    await v.say("", "What's the weather?");
    await letGo(mic);
    expect(v.session.stop).toHaveBeenCalledOnce();
    expect(onSend).toHaveBeenCalledWith("What's the weather?", "voice");
    expect(v.recorder.stop).toHaveBeenCalled();
    expect(mic.getAttribute("aria-pressed")).toBe("false");
  });

  it("with auto-send off, the transcript lands in the box to edit", async () => {
    const v = fakeVoice();
    const { onSend, mic } = renderComposer(v.engines, { autoSend: false });
    await hold(mic);
    await v.say("", "Remind me at six");
    await letGo(mic);
    expect(onSend).not.toHaveBeenCalled();
    const box = screen.getByRole("textbox", { name: "Message Jarvis" });
    expect((box as HTMLTextAreaElement).value).toBe("Remind me at six");
    expect(document.activeElement).toBe(box);
  });

  it("adds to text already typed instead of sending it", async () => {
    const v = fakeVoice();
    const { onSend, mic } = renderComposer(v.engines);
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: "Summarise:" } });
    await hold(mic);
    await v.say("", "the last meeting");
    await letGo(mic);
    expect(onSend).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: "Message Jarvis" }) as HTMLTextAreaElement).value).toBe(
      "Summarise: the last meeting",
    );
  });

  it("holding Space outside the text box talks; Space in the box still types", async () => {
    const v = fakeVoice();
    const { onSend } = renderComposer(v.engines);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    });
    expect(v.engine.start).toHaveBeenCalledOnce();
    await v.say("", "Hello");
    await act(async () => {
      fireEvent.keyUp(document.body, { key: " ", code: "Space" });
    });
    expect(onSend).toHaveBeenCalledWith("Hello", "voice");

    const box = screen.getByRole("textbox", { name: "Message Jarvis" });
    await act(async () => {
      fireEvent.keyDown(box, { key: " ", code: "Space" });
    });
    expect(v.engine.start).toHaveBeenCalledOnce();
  });

  it("Space or Enter held on the focused button talks too", async () => {
    const v = fakeVoice();
    const { onSend, mic } = renderComposer(v.engines);
    await act(async () => {
      fireEvent.keyDown(mic, { key: "Enter" });
    });
    await v.say("", "Hi there");
    await act(async () => {
      fireEvent.keyUp(mic, { key: "Enter" });
    });
    expect(onSend).toHaveBeenCalledWith("Hi there", "voice");
  });

  it("Escape cancels and discards what was heard, releasing the microphone", async () => {
    const v = fakeVoice();
    const { onSend, mic, status } = renderComposer(v.engines);
    await hold(mic);
    await v.say("", "never mind");
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    expect(v.session.abort).toHaveBeenCalledOnce();
    expect(v.recorder.stop).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(status.textContent).toBe("");
  });

  it("a blocked microphone explains how to allow it", async () => {
    const v = fakeVoice({ deny: new VoiceError("not-allowed") });
    const { mic, status } = renderComposer(v.engines);
    await hold(mic);
    expect(status.textContent).toMatch(/Microphone access is blocked/);
    expect(v.engine.start).not.toHaveBeenCalled();
  });

  it("a tap hints to hold, and nothing is sent", async () => {
    const v = fakeVoice();
    let open!: () => void;
    v.recorder.start.mockImplementation(() => new Promise<void>((r) => (open = r)));
    const { onSend, mic, status } = renderComposer(v.engines);
    await hold(mic);
    await letGo(mic);
    await act(async () => open());
    expect(v.engine.start).not.toHaveBeenCalled();
    expect(v.recorder.stop).toHaveBeenCalled();
    expect(status.textContent).toMatch(/Hold the button/);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("without speech recognition, pressing explains why voice is unavailable", async () => {
    const v = fakeVoice({ sttSupported: false });
    const { mic, status } = renderComposer(v.engines);
    expect(mic.getAttribute("aria-disabled")).toBe("true");
    expect(status.textContent).toBe("");
    await hold(mic);
    expect(status.textContent).toMatch(/no built-in speech recognition/);
    expect(v.recorder.start).not.toHaveBeenCalled();
  });

  it("is disabled while a reply streams", async () => {
    const v = fakeVoice();
    const { mic } = renderComposer(v.engines, { streaming: true });
    expect(mic.getAttribute("aria-disabled")).toBe("true");
    await hold(mic);
    expect(v.recorder.start).not.toHaveBeenCalled();
  });

  it("unmounting while listening releases the microphone", async () => {
    const v = fakeVoice();
    const { mic } = renderComposer(v.engines);
    await hold(mic);
    cleanup();
    expect(v.session.abort).toHaveBeenCalled();
    expect(v.recorder.stop).toHaveBeenCalled();
  });

  it("passes axe while idle and while listening", async () => {
    const v = fakeVoice();
    const { mic } = renderComposer(v.engines);
    expect((await axe.run(document.body)).violations).toEqual([]);
    await hold(mic);
    await v.say("hello", "Hi");
    expect((await axe.run(document.body)).violations).toEqual([]);
  });
});

describe("hands-free in the composer (S19)", () => {
  it("toggling Hands-free listens without holding, and a pause sends even with auto-send off", async () => {
    const v = fakeVoice();
    let vad: import("../../voice/ports").VoiceActivityHandlers | null = null;
    const engines: VoiceEngines = {
      ...v.engines,
      voiceActivity: [
        {
          id: "energy",
          label: "loudness",
          isSupported: () => true,
          start: async (_i, h) => {
            vad = h;
            return { level: () => {}, stop: () => {} };
          },
        },
      ],
    };
    const { onSend, status } = renderComposer(engines, { autoSend: false });
    const toggle = screen.getByRole("button", { name: "Hands-free" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await act(async () => {
      fireEvent.click(toggle);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toBe("Hands-free: just talk. Escape stops listening.");
    await act(async () => vad?.onSpeechStart());
    expect(status.textContent).toBe("Hearing you… pause to send.");
    await v.say("", "Turn on the lights");
    await act(async () => {
      vad?.onSpeechEnd();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(onSend).toHaveBeenCalledWith("Turn on the lights", "voice");
    expect((await axe.run(document.body)).violations).toEqual([]);
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(v.recorder.stop).toHaveBeenCalled();
  });
});

describe("wake word in the composer (S21)", () => {
  it("waits on this device with no network calls and no recognition, then chimes and sends what follows", async () => {
    const v = fakeVoice();
    let vad: import("../../voice/ports").VoiceActivityHandlers | null = null;
    let wake: (() => void) | null = null;
    const wakeStop = vi.fn();
    const engines: VoiceEngines = {
      ...v.engines,
      voiceActivity: [
        {
          id: "energy",
          label: "loudness",
          isSupported: () => true,
          start: async (_i, h) => {
            vad = h;
            return { level: () => {}, stop: () => {} };
          },
        },
      ],
      wakeWord: {
        id: "wake",
        label: "“Hey Jarvis”",
        isSupported: () => true,
        start: async (_i, h) => {
          wake = h.onWake;
          return { stop: wakeStop };
        },
      },
    };
    const fetchSpy = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { onSend, status } = renderComposer(engines, { voice: { wakeWord: true } });
      const toggle = screen.getByRole("button", { name: "Hands-free" });
      await act(async () => {
        fireEvent.click(toggle);
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(status.textContent).toBe(
        "Say “Hey Jarvis” to start. Heard on this device only; nothing is sent until then. Escape stops.",
      );
      expect(v.recorder.start).toHaveBeenCalledWith(expect.objectContaining({ record: false }));
      expect(screen.getByText("Mic on")).toBeTruthy(); // the open microphone is always shown
      // Privacy (RISK-12): while waiting, nothing is recognised and nothing goes over the network.
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect(v.engine.start).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect((await axe.run(document.body)).violations).toEqual([]);

      await act(async () => {
        wake?.();
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(wakeStop).toHaveBeenCalled();
      expect(v.engine.start).toHaveBeenCalledTimes(1);
      expect(status.textContent).toBe("Hands-free: just talk. Escape stops listening.");
      await act(async () => vad?.onSpeechStart());
      await v.say("", "Lights on");
      await act(async () => {
        vad?.onSpeechEnd();
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(onSend).toHaveBeenCalledWith("Lights on", "voice");

      // Back to waiting; Escape leaves hands-free and closes the microphone.
      await act(async () => new Promise((r) => setTimeout(r, 0)));
      expect(status.textContent).toMatch(/Say “Hey Jarvis”/);
      await act(async () => {
        fireEvent.keyDown(window, { key: "Escape" });
      });
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
      expect(wakeStop).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("Mic on")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

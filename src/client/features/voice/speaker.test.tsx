// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStreamEvent } from "../../../shared/validators/chat";
import { renderWithProviders } from "../../test-utils/render";
import type { SpeechToTextHandlers, TextToSpeechEngine, VoiceEngines } from "../../voice/ports";
import { VoiceEnginesProvider } from "../../voice/VoiceEnginesContext";
import { ChatPanel } from "../chat/ChatPanel";
import type { StreamFn } from "../chat/useChat";
import { DEFAULT_VOICE_PREFS, type VoicePrefs } from "./prefs";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const META: ChatStreamEvent = {
  event: "meta",
  data: {
    conversationId: "c1",
    title: "Hi",
    connectionId: "k",
    connectionLabel: "Fast",
    providerKind: "groq",
    model: "m",
  },
};
const reply: StreamFn = async function* () {
  yield META;
  yield { event: "delta", data: { text: "**Sure.** Here is `code` and [a link](https://x.test)." } };
  yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
};

/** Fake engines: STT the test drives with `say`, and TTS that records what it was asked to speak. */
function fakeEngines() {
  let h: SpeechToTextHandlers | null = null;
  const spoken: { text: string; signal: AbortSignal; opts: unknown }[] = [];
  const tts: TextToSpeechEngine = {
    id: "fake-tts",
    label: "fake voices",
    isSupported: () => true,
    voices: async () => [],
    speak: vi.fn((text, opts, signal) => {
      spoken.push({ text, signal, opts });
      return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    }),
  };
  const engines: VoiceEngines = {
    recorder: { isSupported: () => true, start: vi.fn(async () => {}), stop: vi.fn(async () => null) },
    speechToText: [
      {
        id: "browser",
        label: "fake",
        isSupported: () => true,
        start: (_o, handlers) => {
          h = handlers;
          return { stop: () => h?.onEnd(), abort: () => h?.onEnd() };
        },
      },
    ],
    textToSpeech: [tts],
  };
  return { engines, spoken, say: (t: string) => act(() => h?.onFinal(t)) };
}

function renderChat(engines: VoiceEngines, voice: Partial<VoicePrefs> = {}) {
  renderWithProviders(
    <VoiceEnginesProvider engines={engines}>
      <main>
        <ChatPanel stream={reply} empty={<p>Say hello</p>} voice={{ ...DEFAULT_VOICE_PREFS, ...voice }} />
      </main>
    </VoiceEnginesProvider>,
  );
}

async function typeAndSend(text: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
  });
  await screen.findByRole("button", { name: /Read aloud|Stop reading/ });
}

async function speakAndSend(say: (t: string) => Promise<void> | void, text: string) {
  const mic = screen.getByRole("button", { name: "Hold to talk" });
  await act(async () => {
    fireEvent.pointerDown(mic, { button: 0, pointerId: 1 });
  });
  await say(text);
  await act(async () => {
    fireEvent.pointerUp(mic, { pointerId: 1 });
  });
  await screen.findByRole("button", { name: /Read aloud|Stop reading/ });
}

const SPEAKABLE = "Sure. Here is code and a link.";

describe("spoken replies (S15)", () => {
  it("after a spoken message, reads the reply aloud as speakable text with the user's voice settings", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { voice: "uk", rate: 1.2, pitch: 0.9, language: "en-GB" });
    await speakAndSend(f.say, "Tell me something");
    expect(f.spoken.map((s) => s.text)).toEqual([SPEAKABLE]);
    expect(f.spoken[0].opts).toEqual({ voice: "uk", rate: 1.2, pitch: 0.9, lang: "en-GB" });
    expect(screen.getByRole("button", { name: "Stop reading" })).toBeTruthy();
  });

  it("after a typed message, stays quiet unless set to always", async () => {
    const f = fakeEngines();
    renderChat(f.engines);
    await typeAndSend("Typed question");
    expect(f.spoken).toEqual([]);
    cleanup();
    const g = fakeEngines();
    renderChat(g.engines, { autoSpeak: "always" });
    await typeAndSend("Typed question");
    expect(g.spoken.map((s) => s.text)).toEqual([SPEAKABLE]);
  });

  it("never: only Read aloud speaks, and Stop reading stops it", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "never" });
    await speakAndSend(f.say, "Hello");
    expect(f.spoken).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(f.spoken).toHaveLength(1);
    fireEvent.click(await screen.findByRole("button", { name: "Stop reading" }));
    expect(f.spoken[0].signal.aborted).toBe(true);
    expect(await screen.findByRole("button", { name: "Read aloud" })).toBeTruthy();
  });

  it("starting to talk stops a reply being read (barge-in)", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "always" });
    await typeAndSend("Question");
    expect(f.spoken[0].signal.aborted).toBe(false);
    await act(async () => {
      fireEvent.pointerDown(screen.getByRole("button", { name: "Hold to talk" }), { button: 0, pointerId: 1 });
    });
    expect(f.spoken[0].signal.aborted).toBe(true);
  });

  it("leaving the conversation stops speech", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "always" });
    await typeAndSend("Question");
    cleanup();
    expect(f.spoken[0].signal.aborted).toBe(true);
  });

  it("reads replies with the engine chosen in settings, falling back to whichever this browser supports (S16)", async () => {
    const server: TextToSpeechEngine = {
      id: "server",
      label: "server",
      isSupported: () => true,
      voices: async () => [],
      speak: vi.fn(async () => {}),
    };
    const f = fakeEngines();
    renderChat({ ...f.engines, textToSpeech: [...f.engines.textToSpeech, server] }, { ttsPrefer: "server" });
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: "Hi" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    fireEvent.click(await screen.findByRole("button", { name: "Read aloud" }));
    expect(server.speak).toHaveBeenCalledTimes(1);
    expect(f.spoken).toEqual([]);
    cleanup();
    const g = fakeEngines();
    renderChat(
      { ...g.engines, textToSpeech: [...g.engines.textToSpeech, { ...server, isSupported: () => false }] },
      {
        ttsPrefer: "server",
        autoSpeak: "always",
      },
    );
    await typeAndSend("Hi");
    expect(g.spoken).toHaveLength(1);
  });

  it("without a text-to-speech engine there is no Read aloud button", async () => {
    const f = fakeEngines();
    renderChat({ ...f.engines, textToSpeech: [] }, { autoSpeak: "always" });
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: "Hi" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    await screen.findByRole("button", { name: "Copy" });
    expect(screen.queryByRole("button", { name: "Read aloud" })).toBeNull();
    expect((await axe.run(document.body)).violations).toEqual([]);
  });
});

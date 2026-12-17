// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStreamEvent } from "../../../shared/validators/chat";
import { ToastProvider } from "../../components/Toast";
import { renderWithProviders } from "../../test-utils/render";
import type { SpeechToTextHandlers, TextToSpeechEngine, VoiceEngines } from "../../voice/ports";
import { VoiceEnginesProvider } from "../../voice/VoiceEnginesContext";
import { ChatPanel } from "../chat/ChatPanel";
import type { StreamFn } from "../chat/useChat";
import { DEFAULT_VOICE_PREFS, type VoicePrefs } from "./prefs";
import { FALLBACK_NOTICE } from "./Speaker";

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
  const spoken: { text: string; signal: AbortSignal; opts: unknown; finish: () => void }[] = [];
  const tts: TextToSpeechEngine = {
    id: "fake-tts",
    label: "fake voices",
    isSupported: () => true,
    voices: async () => [],
    // Each sentence "plays" until the test finishes it (or it is stopped).
    speak: vi.fn(
      (text, opts, signal) =>
        new Promise<void>((resolve) => {
          spoken.push({ text, signal, opts, finish: resolve });
          signal.addEventListener("abort", () => resolve());
        }),
    ),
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
  /** Finishes the sentence playing now, so the next one starts. */
  const finishSentence = () => act(async () => spoken.at(-1)?.finish());
  return { engines, spoken, finishSentence, say: (t: string) => act(() => h?.onFinal(t)) };
}

function renderChat(engines: VoiceEngines, voice: Partial<VoicePrefs> = {}, stream: StreamFn = reply) {
  renderWithProviders(
    <ToastProvider>
      <VoiceEnginesProvider engines={engines}>
        <main>
          <ChatPanel stream={stream} empty={<p>Say hello</p>} voice={{ ...DEFAULT_VOICE_PREFS, ...voice }} />
        </main>
      </VoiceEnginesProvider>
    </ToastProvider>,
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

/** The reply, spoken a sentence at a time (S17). */
const SENTENCES = ["Sure.", "Here is code and a link."];

describe("spoken replies (S15)", () => {
  it("after a spoken message, reads the reply aloud as speakable text with the user's voice settings", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { voice: "uk", rate: 1.2, pitch: 0.9, language: "en-GB" });
    await speakAndSend(f.say, "Tell me something");
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(SENTENCES.slice(0, 1)));
    expect(f.spoken[0].opts).toEqual({ voice: "uk", rate: 1.2, pitch: 0.9, lang: "en-GB" });
    expect(screen.getByRole("button", { name: "Stop reading" })).toBeTruthy();
    await f.finishSentence();
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(SENTENCES));
    await f.finishSentence();
    expect(await screen.findByRole("button", { name: "Read aloud" })).toBeTruthy();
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
    await waitFor(() => expect(g.spoken.map((s) => s.text)).toEqual(SENTENCES.slice(0, 1)));
  });

  it("marks a turn spoken only when its reply will be read aloud, so the reply is written for the ear (S40)", async () => {
    const bodies: unknown[] = [];
    const recording: StreamFn = (body, signal) => {
      bodies.push(body);
      return reply(body, signal);
    };
    const e = fakeEngines();
    renderChat(e.engines, {}, recording);
    await typeAndSend("Typed question");
    expect(bodies[0]).not.toHaveProperty("spoken");
    cleanup();
    bodies.length = 0;
    const f = fakeEngines();
    renderChat(f.engines, {}, recording);
    await speakAndSend(f.say, "Spoken question");
    expect(bodies[0]).toMatchObject({ content: "Spoken question", spoken: true });
    cleanup();
    bodies.length = 0;
    const g = fakeEngines();
    renderChat(g.engines, { autoSpeak: "never" }, recording);
    await speakAndSend(g.say, "Spoken but never read");
    expect(bodies[0]).not.toHaveProperty("spoken");
    cleanup();
    bodies.length = 0;
    const h = fakeEngines();
    renderChat(h.engines, { autoSpeak: "always" }, recording);
    await typeAndSend("Typed, read anyway");
    expect(bodies[0]).toMatchObject({ spoken: true });
  });

  it("never: only Read aloud speaks, and Stop reading stops it", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "never" });
    await speakAndSend(f.say, "Hello");
    expect(f.spoken).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    await waitFor(() => expect(f.spoken).toHaveLength(1));
    fireEvent.click(await screen.findByRole("button", { name: "Stop reading" }));
    expect(f.spoken[0].signal.aborted).toBe(true);
    expect(await screen.findByRole("button", { name: "Read aloud" })).toBeTruthy();
  });

  it("starting to talk stops a reply being read (barge-in)", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "always" });
    await typeAndSend("Question");
    await waitFor(() => expect(f.spoken[0].signal.aborted).toBe(false));
    await act(async () => {
      fireEvent.pointerDown(screen.getByRole("button", { name: "Hold to talk" }), { button: 0, pointerId: 1 });
    });
    expect(f.spoken[0].signal.aborted).toBe(true);
  });

  it("leaving the conversation stops speech", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "always" });
    await typeAndSend("Question");
    await waitFor(() => expect(f.spoken).toHaveLength(1));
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
    await waitFor(() => expect(vi.mocked(server.speak).mock.calls.map((c) => c[0])).toEqual(SENTENCES));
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
    await waitFor(() => expect(g.spoken).toHaveLength(1));
  });

  it("finishes in the browser's voice, saying so once, when the server voice fails part-way (S43)", async () => {
    let calls = 0;
    const server: TextToSpeechEngine = {
      id: "server",
      label: "server",
      isSupported: () => true,
      voices: async () => [],
      speak: vi.fn(),
      prepare: vi.fn(async () => {
        if (++calls > 1) throw new Error("server voice down");
        return { play: async () => {} };
      }),
    };
    const f = fakeEngines();
    const browser = { ...f.engines.textToSpeech[0], id: "browser" };
    renderChat({ ...f.engines, textToSpeech: [browser, server] }, { ttsPrefer: "server", voice: "troy" });
    await typeAndSend("Hi");
    fireEvent.click(await screen.findByRole("button", { name: "Read aloud" }));
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual([FALLBACK_NOTICE]));
    await f.finishSentence();
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual([FALLBACK_NOTICE, SENTENCES[1]]));
    // The server's voice id means nothing to the browser, which picks its own.
    expect(f.spoken[1].opts).not.toMatchObject({ voice: "troy" });
    await f.finishSentence();
    expect(await screen.findByText(/finishes in the browser's voice/)).toBeTruthy();
    expect(screen.getAllByText(/finishes in the browser's voice/)).toHaveLength(1);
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

describe("streaming speech (S17)", () => {
  /** A reply that pauses after its first sentence until the test releases the rest. */
  function gatedReply() {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const stream: StreamFn = async function* () {
      yield META;
      yield { event: "delta", data: { text: "First thought. Still wri" } };
      await gate;
      yield { event: "delta", data: { text: "ting this one. Last" } };
      yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
    };
    return { stream, release: () => act(async () => release()) };
  }

  function renderStreaming(engines: VoiceEngines, stream: StreamFn) {
    renderWithProviders(
      <VoiceEnginesProvider engines={engines}>
        <main>
          <ChatPanel stream={stream} empty={<p>Say hello</p>} voice={{ ...DEFAULT_VOICE_PREFS, autoSpeak: "always" }} />
        </main>
      </VoiceEnginesProvider>,
    );
  }

  async function send(text: string) {
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: text } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  }

  it("starts speaking the first sentence while the reply is still being written", async () => {
    const f = fakeEngines();
    const g = gatedReply();
    renderStreaming(f.engines, g.stream);
    await send("Think aloud");
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(["First thought."]));
    // The reply hasn't finished: its unfinished sentence waits.
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
    await g.release();
    await f.finishSentence();
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(["First thought.", "Still writing this one."]));
    await f.finishSentence();
    await waitFor(() => expect(f.spoken.at(-1)?.text).toBe("Last."));
    await f.finishSentence();
    // Time to first audio is measured from sending and shown with the reply.
    expect(await screen.findByText(/first audio \d+ ms/)).toBeTruthy();
  });

  it("stopping the reply stops the speech too", async () => {
    const f = fakeEngines();
    const g = gatedReply();
    renderStreaming(f.engines, g.stream);
    await send("Think aloud");
    await waitFor(() => expect(f.spoken).toHaveLength(1));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Stop generating|Stop/ }));
    });
    await waitFor(() => expect(f.spoken[0].signal.aborted).toBe(true));
    await g.release();
    expect(f.spoken).toHaveLength(1);
  });

  it("highlights the sentence being spoken in the reply", async () => {
    const highlights = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class {
        ranges: Range[];
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      },
    );
    try {
      const f = fakeEngines();
      renderChat(f.engines, { autoSpeak: "always" });
      await typeAndSend("Question");
      await waitFor(() => expect(highlights.get("jarvis-spoken")?.ranges[0].toString()).toBe("Sure"));
      await f.finishSentence();
      await waitFor(() =>
        expect(highlights.get("jarvis-spoken")?.ranges[0].toString()).toBe("Here is code and a link"),
      );
      await f.finishSentence();
      await waitFor(() => expect(highlights.has("jarvis-spoken")).toBe(false));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("highlights a sentence by its on-screen words when it is said differently (S41)", async () => {
    const highlights = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class {
        ranges: Range[];
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      },
    );
    const normalised: StreamFn = async function* () {
      yield META;
      yield { event: "delta", data: { text: "It needs 5 GB, e.g. for v2.1." } };
      yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
    };
    try {
      const f = fakeEngines();
      renderChat(f.engines, { autoSpeak: "always" }, normalised);
      await typeAndSend("Question");
      await waitFor(() => expect(f.spoken[0]?.text).toBe("It needs 5 gigabytes, for example for version 2.1."));
      await waitFor(() =>
        expect(highlights.get("jarvis-spoken")?.ranges[0].toString()).toBe("It needs 5 GB, e.g. for v2.1"),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("voice session, orb and captions (S18)", () => {
  const phase = () => document.querySelector(".voice-status")?.getAttribute("data-phase");
  const status = () =>
    screen
      .getAllByRole("status")
      .map((s) => s.textContent)
      .join(" | ");

  it("shows thinking, then speaking with captions of both sides, and Escape stops it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const stream: StreamFn = async function* () {
      yield META;
      await gate;
      yield { event: "delta", data: { text: "First thought. More" } };
      yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
    };
    const f = fakeEngines();
    renderWithProviders(
      <VoiceEnginesProvider engines={f.engines}>
        <main>
          <ChatPanel stream={stream} empty={<p>Say hello</p>} voice={{ ...DEFAULT_VOICE_PREFS, autoSpeak: "always" }} />
        </main>
      </VoiceEnginesProvider>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: "Ponder this" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(phase()).toBe("thinking");
    expect(status()).toMatch(/Thinking… Escape stops the reply\./);
    expect(document.querySelector(".voice-orb")?.getAttribute("data-phase")).toBe("thinking");
    expect(screen.getByText("You:").parentElement?.textContent).toBe("You: Ponder this");

    await act(async () => release());
    await waitFor(() => expect(phase()).toBe("speaking"));
    expect(screen.getByText("Jarvis:").parentElement?.textContent).toBe("Jarvis: First thought.");
    expect(status()).toMatch(/Speaking\. Escape stops/);
    expect((await axe.run(document.body)).violations).toEqual([]);

    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(f.spoken[0].signal.aborted).toBe(true);
    await waitFor(() => expect(phase()).toBe("idle"));
    expect(screen.queryByText("Jarvis:")).toBeNull();
  });

  it("listening shows the orb and the words heard; a typed reply that isn't spoken ends idle", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "never" });
    const mic = screen.getByRole("button", { name: "Hold to talk" });
    await act(async () => {
      fireEvent.pointerDown(mic, { button: 0, pointerId: 1 });
    });
    expect(phase()).toBe("listening");
    expect(document.querySelector(".voice-orb")).toBeTruthy();
    await f.say("Hello there");
    await act(async () => {
      fireEvent.pointerUp(mic, { pointerId: 1 });
    });
    await screen.findByRole("button", { name: "Read aloud" });
    await waitFor(() => expect(phase()).toBe("idle"));
    expect(document.querySelector(".voice-orb")).toBeNull();
  });
});

describe("barge-in (S20)", () => {
  it("talking over Jarvis stops the speech and the reply, keeping only what was said, then sends the new words", async () => {
    // The reply keeps streaming until it is stopped, as a real stream would.
    const stream: StreamFn = async function* (body, signal) {
      yield META;
      if (body.content !== "Tell me a story") return;
      yield { event: "delta", data: { text: "First sentence. Second sentence. Third sentence. " } };
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    };
    const f = fakeEngines();
    let vad: import("../../voice/ports").VoiceActivityHandlers | null = null;
    const restart = vi.fn();
    const engines: VoiceEngines = {
      ...f.engines,
      recorder: { ...f.engines.recorder, stream: () => ({}) as MediaStream, restart },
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
    const trim = vi.fn(async () => true);
    renderWithProviders(
      <VoiceEnginesProvider engines={engines}>
        <main>
          <ChatPanel
            stream={stream}
            trim={trim}
            empty={<p>Say hello</p>}
            voice={{ ...DEFAULT_VOICE_PREFS, bargeIn: true }}
          />
        </main>
      </VoiceEnginesProvider>,
    );
    const phase = () => document.querySelector(".voice-status")?.getAttribute("data-phase");
    const tick = () => act(async () => new Promise((r) => setTimeout(r, 0)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hands-free" })));
    await tick();
    await act(async () => vad?.onSpeechStart());
    await f.say("Tell me a story");
    await act(async () => vad?.onSpeechEnd());
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(["First sentence."]));
    await f.finishSentence();
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(["First sentence.", "Second sentence."]));
    await tick();
    expect(phase()).toBe("speaking");

    // The user talks over the second sentence, long enough to count.
    await act(async () => vad?.onSpeechStart());
    expect(restart).toHaveBeenCalled();
    await waitFor(() => expect(phase()).toBe("listening"), { timeout: 2000 });
    expect(f.spoken[1].signal.aborted).toBe(true);
    const reply = screen.getAllByRole("listitem").at(-1) as HTMLElement;
    expect(reply.textContent).toContain("First sentence. Second sentence.");
    expect(reply.textContent).not.toContain("Third sentence.");
    expect(trim).toHaveBeenCalledWith("c1", "First sentence. Second sentence.");
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy(); // the stream was stopped

    await f.say("Actually, a joke");
    await act(async () => vad?.onSpeechEnd());
    await waitFor(() => expect(screen.getByText("Actually, a joke")).toBeTruthy());
    expect((await axe.run(document.body)).violations).toEqual([]);
  });
});

describe("spoken errors (S27)", () => {
  const failing: StreamFn = async function* () {
    yield META;
    yield { event: "error", data: { kind: "rate_limit", message: "429 from upstream: slow down" } };
  };

  async function talk(say: (t: string) => Promise<void> | void, text: string) {
    const mic = screen.getByRole("button", { name: "Hold to talk" });
    await act(async () => {
      fireEvent.pointerDown(mic, { button: 0, pointerId: 1 });
    });
    await say(text);
    await act(async () => {
      fireEvent.pointerUp(mic, { pointerId: 1 });
    });
  }

  it("says briefly that a spoken turn failed, never the provider's own message", async () => {
    const f = fakeEngines();
    renderChat(f.engines, {}, failing);
    await talk(f.say, "Hello");
    await waitFor(() => expect(f.spoken.map((s) => s.text)).toEqual(["The model is busy right now."]));
    await f.finishSentence();
    await waitFor(() =>
      expect(f.spoken.map((s) => s.text)).toEqual(["The model is busy right now.", "Try again in a moment."]),
    );
    expect(await screen.findByText(/rate limiting you/)).toBeTruthy();
  });

  it("stays quiet for a typed turn, or when spoken replies are off", async () => {
    const f = fakeEngines();
    renderChat(f.engines, {}, failing);
    fireEvent.change(screen.getByRole("textbox", { name: "Message Jarvis" }), { target: { value: "Typed" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    await screen.findByText(/rate limiting you/);
    expect(f.spoken).toEqual([]);
    cleanup();
    const g = fakeEngines();
    renderChat(g.engines, { autoSpeak: "never" }, failing);
    await talk(g.say, "Hello");
    await screen.findByText(/rate limiting you/);
    expect(g.spoken).toEqual([]);
  });
});

describe("long replies: speaking limit and voice commands (S42)", () => {
  const LONG = [
    "Here is the gist of the answer for you now. It is short.",
    "",
    "More detail follows here. And a little more.",
    "",
    "```py",
    "x = (1 + 2)",
    "```",
  ].join("\n");
  function recording(text = LONG) {
    const bodies: { content?: string }[] = [];
    const stream: StreamFn = async function* (body) {
      bodies.push(body);
      yield META;
      yield { event: "delta", data: { text } };
      yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
    };
    return { bodies, stream };
  }
  const said = (f: ReturnType<typeof fakeEngines>) => f.spoken.map((s) => s.text);
  /** Finishes sentences until `n` have been spoken. */
  async function playThrough(f: ReturnType<typeof fakeEngines>, n: number) {
    while (f.spoken.length < n) {
      await f.finishSentence();
      await act(async () => new Promise((r) => setTimeout(r, 300)));
    }
  }

  it("stops at the first paragraph, says the rest is on screen, marks it, and keeps going on request", async () => {
    const f = fakeEngines();
    const r = recording();
    renderChat(f.engines, { speakLimit: "paragraph" }, r.stream);
    await speakAndSend(f.say, "Explain it");
    await playThrough(f, 3);
    expect(said(f)).toEqual(["Here is the gist of the answer for you now.", "It is short.", "The rest is on screen."]);
    expect(await screen.findByText(/Read aloud up to the dotted underline/)).toBeTruthy();
    expect((await axe.run(document.body)).violations).toEqual([]);
    await f.finishSentence();

    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    await waitFor(() => expect(said(f).at(-1)).toBe("More detail follows here."));
    await playThrough(f, 6);
    expect(said(f).slice(3)).toEqual([
      "More detail follows here.",
      "And a little more.",
      "I've put the Python on screen.",
    ]);
    expect(r.bodies).toHaveLength(1);
  });

  it("'keep going', 'say that again', 'read the code' and 'stop' are done on the device, never sent to the model", async () => {
    const f = fakeEngines();
    const r = recording();
    renderChat(f.engines, { speakLimit: "paragraph" }, r.stream);
    await speakAndSend(f.say, "Explain it");
    await playThrough(f, 3);
    await f.finishSentence();

    await speakAndSend(f.say, "Keep going");
    await waitFor(() => expect(said(f).at(-1)).toBe("More detail follows here."));

    await speakAndSend(f.say, "Say that again");
    await waitFor(() => expect(said(f).at(-1)).toBe("Here is the gist of the answer for you now."));

    await speakAndSend(f.say, "Read the code");
    await waitFor(() => expect(said(f).at(-1)).toBe("Here's the Python, line by line."));
    await f.finishSentence();
    await waitFor(() => expect(said(f).at(-1)).toBe("x equals, open bracket, 1 plus 2, close bracket."));

    await speakAndSend(f.say, "Stop");
    await waitFor(() => expect(f.spoken.at(-1)?.signal.aborted).toBe(true));
    expect(r.bodies.map((b) => b.content)).toEqual(["Explain it"]);
  });

  it("a typed command is a message for the model", async () => {
    const f = fakeEngines();
    const r = recording("Stopping is easy.");
    renderChat(f.engines, {}, r.stream);
    await typeAndSend("Stop");
    expect(r.bodies.map((b) => b.content)).toEqual(["Stop"]);
  });

  it("'keep going' after the whole reply was said says so", async () => {
    const f = fakeEngines();
    const r = recording("All of it.");
    renderChat(f.engines, {}, r.stream);
    await speakAndSend(f.say, "Hi");
    await playThrough(f, 1);
    await f.finishSentence();
    await speakAndSend(f.say, "Keep going");
    await waitFor(() => expect(said(f).at(-1)).toBe("That's everything."));
  });

  it("pauses briefly between paragraphs", async () => {
    const f = fakeEngines();
    renderChat(f.engines, { autoSpeak: "always" }, recording("First paragraph.\n\nSecond paragraph.").stream);
    await typeAndSend("Question");
    await waitFor(() => expect(said(f)).toEqual(["First paragraph."]));
    await f.finishSentence();
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(said(f)).toEqual(["First paragraph."]);
    await waitFor(() => expect(said(f)).toEqual(["First paragraph.", "Second paragraph."]));
  });
});

describe("hands-free with the speaking limit and commands (S42)", () => {
  it("re-arms after a command, and talking over 'keep going' still barges in", async () => {
    const bodies: string[] = [];
    const stream: StreamFn = async function* (body) {
      bodies.push(body.content ?? "");
      yield META;
      yield {
        event: "delta",
        data: { text: "Here is the gist of the answer for you now. It is short.\n\nMore detail. Even more detail." },
      };
      yield { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } };
    };
    const f = fakeEngines();
    let vad: import("../../voice/ports").VoiceActivityHandlers | null = null;
    const engines: VoiceEngines = {
      ...f.engines,
      recorder: { ...f.engines.recorder, stream: () => ({}) as MediaStream, restart: vi.fn() },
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
    renderWithProviders(
      <VoiceEnginesProvider engines={engines}>
        <main>
          <ChatPanel
            stream={stream}
            empty={<p>Say hello</p>}
            voice={{ ...DEFAULT_VOICE_PREFS, bargeIn: true, speakLimit: "paragraph" }}
          />
        </main>
      </VoiceEnginesProvider>,
    );
    const phase = () => document.querySelector(".voice-status")?.getAttribute("data-phase");
    const tick = (ms = 0) => act(async () => new Promise((r) => setTimeout(r, ms)));
    const talk = async (words: string) => {
      await act(async () => vad?.onSpeechStart());
      await f.say(words);
      await act(async () => vad?.onSpeechEnd());
    };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hands-free" })));
    await tick();
    await talk("Explain it");
    await waitFor(() => expect(f.spoken).toHaveLength(1));
    while (f.spoken.length < 3) {
      await f.finishSentence();
      await tick(300);
    }
    expect(f.spoken.at(-1)?.text).toBe("The rest is on screen.");
    await f.finishSentence();
    await waitFor(() => expect(phase()).toBe("listening"));

    // A command: carried out on the device, then listening re-arms by itself.
    await talk("Keep going");
    await waitFor(() => expect(f.spoken.at(-1)?.text).toBe("More detail."));
    await tick();
    expect(phase()).toBe("speaking");

    // Talking over it stops it, as for any reply.
    await act(async () => vad?.onSpeechStart());
    await waitFor(() => expect(phase()).toBe("listening"), { timeout: 2000 });
    expect(f.spoken.at(-1)?.signal.aborted).toBe(true);
    expect(bodies).toEqual(["Explain it"]);
  });
});

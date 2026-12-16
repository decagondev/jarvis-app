import { describe, expect, it, vi } from "vitest";
import { VoiceError } from "../ports";
import { type AudioOut, createWebAudioOut, type PlayAudio, ServerTextToSpeech, type SpeechApi } from "./server-tts";

/** An output that plays decoded clips with `play`. */
const out = (play: PlayAudio = async () => {}): AudioOut => ({
  load: async (blob) => (signal) => play(blob, signal),
  unlock: vi.fn(),
  level: () => 0.5,
});

const audio = (n: number) => new Response(new Uint8Array([n]), { headers: { "content-type": "audio/mpeg" } });

function fakeApi(respond: (text: string) => Response | Promise<Response> = () => audio(1)) {
  const asked: { text: string; voice?: string }[] = [];
  const http: SpeechApi = {
    speak: vi.fn(async (body) => {
      asked.push(body);
      return respond(body.text);
    }),
    voices: vi.fn(async () =>
      Response.json({ engine: "workers-ai", voices: [{ id: "asteria", name: "Asteria", accent: "American" }] }),
    ),
  };
  return { http, asked };
}

describe("ServerTextToSpeech (S16)", () => {
  it("speaks each piece in order, fetching the next while the current one plays", async () => {
    const { http, asked } = fakeApi((t) => audio(t.length));
    const events: string[] = [];
    const play: PlayAudio = async (blob) => {
      events.push(`play ${(await blob.arrayBuffer()).byteLength} after ${asked.length} fetched`);
    };
    const long = `${"First sentence goes here. ".repeat(30)}${"Second part follows on. ".repeat(30)}`;
    await new ServerTextToSpeech(http, out(play), () => true).speak(
      long,
      { voice: "nova" },
      new AbortController().signal,
    );
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((a) => a.text.length <= 600 && a.voice === "nova")).toBe(true);
    expect(asked.map((a) => a.text).join(" ")).toBe(long.trim());
    // The second piece was already being fetched when the first started playing.
    expect(events[0]).toMatch(/after 2 fetched/);
    expect(events.length).toBe(asked.length);
  });

  it("leaves the voice to the saved setting when none is given", async () => {
    const { http, asked } = fakeApi();
    await new ServerTextToSpeech(http, out(), () => true).speak("Hi.", {}, new AbortController().signal);
    expect(asked).toEqual([{ text: "Hi." }]);
  });

  it("stops playing and fetching as soon as it's aborted", async () => {
    const { http, asked } = fakeApi();
    const controller = new AbortController();
    const play: PlayAudio = (_b, signal) =>
      new Promise((resolve) => {
        controller.abort();
        signal.aborted ? resolve() : signal.addEventListener("abort", () => resolve());
      });
    const text = "One piece here. ".repeat(80);
    await new ServerTextToSpeech(http, out(play), () => true).speak(text, {}, controller.signal);
    expect(asked.length).toBeLessThanOrEqual(2);
  });

  it("shows the server's message when it refuses, and a generic one when it's unavailable", async () => {
    const say = (res: Response) =>
      new ServerTextToSpeech(fakeApi(() => res).http, out(), () => true).speak("Hi.", {}, new AbortController().signal);
    await expect(
      say(Response.json({ error: "no_voice", message: "Choose a voice for spoken replies." }, { status: 400 })),
    ).rejects.toMatchObject({ message: "Choose a voice for spoken replies." });
    await expect(say(Response.json({ error: "vault_not_configured" }, { status: 503 }))).rejects.toMatchObject({
      message: expect.stringMatching(/aren't available right now/),
    });
  });

  it("turns a network failure into a voice error, but not after a stop", async () => {
    const http: SpeechApi = { speak: async () => Promise.reject(new TypeError("offline")), voices: vi.fn() };
    const engine = new ServerTextToSpeech(http, out(), () => true);
    await expect(engine.speak("Hi.", {}, new AbortController().signal)).rejects.toBeInstanceOf(VoiceError);
    const stopped = new AbortController();
    stopped.abort();
    await expect(engine.speak("Hi.", {}, stopped.signal)).resolves.toBeUndefined();
  });

  it("lists the server's voices, and none when it can't", async () => {
    const { http } = fakeApi();
    expect(await new ServerTextToSpeech(http, out(), () => true).voices()).toEqual([
      { id: "asteria", name: "Asteria", lang: "American", local: false },
    ]);
    const failing: SpeechApi = { speak: vi.fn(), voices: async () => new Response(null, { status: 500 }) };
    expect(await new ServerTextToSpeech(failing, out(), () => true).voices()).toEqual([]);
    expect(new ServerTextToSpeech(http, out(), () => false).isSupported()).toBe(false);
  });

  it("prepare fetches and decodes one sentence without playing it; unlock reaches the audio output", async () => {
    const { http, asked } = fakeApi();
    const played: Blob[] = [];
    const o = out(async (b) => {
      played.push(b);
    });
    const engine = new ServerTextToSpeech(http, o, () => true);
    const clip = await engine.prepare("Ready.", { voice: "luna" }, new AbortController().signal);
    expect(asked).toEqual([{ text: "Ready.", voice: "luna" }]);
    expect(played).toEqual([]);
    await clip.play(new AbortController().signal);
    expect(played.length).toBe(1);
    engine.unlock();
    expect(o.unlock).toHaveBeenCalled();
  });
});

/** A fake AudioContext whose clock the test moves; records when each source was scheduled. */
function fakeContext() {
  const starts: number[] = [];
  const sources: { onended: (() => void) | null; stopped: boolean }[] = [];
  const ctx = {
    currentTime: 0,
    state: "running",
    destination: {},
    resume: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 2 })),
    createBufferSource() {
      const s = {
        buffer: null as unknown,
        onended: null as (() => void) | null,
        stopped: false,
        connect: () => {},
        start: (at: number) => starts.push(at),
        stop: () => {
          s.stopped = true;
        },
      };
      sources.push(s);
      return s;
    },
  };
  return { ctx, starts, sources };
}

describe("Web Audio output (S17)", () => {
  it("schedules each clip where the previous one ends, so sentences play without a gap", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeContext();
      const audioOut = createWebAudioOut(() => f.ctx as unknown as AudioContext);
      const a = await audioOut.load(new Blob(["a"]));
      const b = await audioOut.load(new Blob(["b"]));
      const signal = new AbortController().signal;
      const first = a(signal);
      // The first clip hands over shortly before its 2 s end, while it is still playing.
      await vi.advanceTimersByTimeAsync(1900);
      await first;
      f.ctx.currentTime = 1.9;
      void b(signal);
      expect(f.starts).toEqual([0, 2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a stop silences the clip and the next one starts straight away", async () => {
    const f = fakeContext();
    const audioOut = createWebAudioOut(() => f.ctx as unknown as AudioContext);
    const a = await audioOut.load(new Blob(["a"]));
    const stop = new AbortController();
    const playing = a(stop.signal);
    stop.abort();
    await playing;
    expect(f.sources[0].stopped).toBe(true);
    f.ctx.currentTime = 0.5;
    await audioOut.load(new Blob(["b"])).then((b) => void b(new AbortController().signal));
    expect(f.starts).toEqual([0, 0.5]);
  });

  it("unlock resumes a suspended context, and without Web Audio an audio element is used", async () => {
    const f = fakeContext();
    f.ctx.state = "suspended";
    createWebAudioOut(() => f.ctx as unknown as AudioContext).unlock();
    expect(f.ctx.resume).toHaveBeenCalled();
    const none = createWebAudioOut(() => null);
    expect(typeof (await none.load(new Blob(["x"])))).toBe("function");
  });
});

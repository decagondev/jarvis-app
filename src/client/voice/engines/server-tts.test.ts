import { describe, expect, it, vi } from "vitest";
import { VoiceError } from "../ports";
import { type PlayAudio, ServerTextToSpeech, type SpeechApi } from "./server-tts";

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
    await new ServerTextToSpeech(http, play, () => true).speak(long, { voice: "nova" }, new AbortController().signal);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((a) => a.text.length <= 600 && a.voice === "nova")).toBe(true);
    expect(asked.map((a) => a.text).join(" ")).toBe(long.trim());
    // The second piece was already being fetched when the first started playing.
    expect(events[0]).toMatch(/after 2 fetched/);
    expect(events.length).toBe(asked.length);
  });

  it("leaves the voice to the saved setting when none is given", async () => {
    const { http, asked } = fakeApi();
    await new ServerTextToSpeech(
      http,
      async () => {},
      () => true,
    ).speak("Hi.", {}, new AbortController().signal);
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
    await new ServerTextToSpeech(http, play, () => true).speak(text, {}, controller.signal);
    expect(asked.length).toBeLessThanOrEqual(2);
  });

  it("shows the server's message when it refuses, and a generic one when it's unavailable", async () => {
    const say = (res: Response) =>
      new ServerTextToSpeech(
        fakeApi(() => res).http,
        async () => {},
        () => true,
      ).speak("Hi.", {}, new AbortController().signal);
    await expect(
      say(Response.json({ error: "no_voice", message: "Choose a voice for spoken replies." }, { status: 400 })),
    ).rejects.toMatchObject({ message: "Choose a voice for spoken replies." });
    await expect(say(Response.json({ error: "vault_not_configured" }, { status: 503 }))).rejects.toMatchObject({
      message: expect.stringMatching(/aren't available right now/),
    });
  });

  it("turns a network failure into a voice error, but not after a stop", async () => {
    const http: SpeechApi = { speak: async () => Promise.reject(new TypeError("offline")), voices: vi.fn() };
    const engine = new ServerTextToSpeech(
      http,
      async () => {},
      () => true,
    );
    await expect(engine.speak("Hi.", {}, new AbortController().signal)).rejects.toBeInstanceOf(VoiceError);
    const stopped = new AbortController();
    stopped.abort();
    await expect(engine.speak("Hi.", {}, stopped.signal)).resolves.toBeUndefined();
  });

  it("lists the server's voices, and none when it can't", async () => {
    const { http } = fakeApi();
    expect(
      await new ServerTextToSpeech(
        http,
        async () => {},
        () => true,
      ).voices(),
    ).toEqual([{ id: "asteria", name: "Asteria", lang: "American", local: false }]);
    const failing: SpeechApi = { speak: vi.fn(), voices: async () => new Response(null, { status: 500 }) };
    expect(
      await new ServerTextToSpeech(
        failing,
        async () => {},
        () => true,
      ).voices(),
    ).toEqual([]);
    expect(
      new ServerTextToSpeech(
        http,
        async () => {},
        () => false,
      ).isSupported(),
    ).toBe(false);
  });
});

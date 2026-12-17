import { describe, expect, it, vi } from "vitest";
import { VoiceError } from "../ports";
import { BrowserTextToSpeech, type SynthLike, type UtteranceLike } from "./browser-tts";

/** A fake speechSynthesis: utterances finish when the test says so (or at once with `auto`). */
function fakeSynth(opts: { voices?: SynthLike["getVoices"] extends () => infer R ? R : never; auto?: boolean } = {}) {
  let voices = opts.voices ?? [];
  const listeners = new Set<() => void>();
  const spoken: UtteranceLike[] = [];
  const synth: SynthLike & { spoken: UtteranceLike[]; loadVoices(v: typeof voices): void } = {
    spoken,
    getVoices: () => voices,
    speak: vi.fn((u: UtteranceLike) => {
      spoken.push(u);
      if (opts.auto) queueMicrotask(() => u.onend?.());
    }),
    cancel: vi.fn(() => {
      for (const u of spoken) u.onerror?.({ error: "interrupted" });
    }),
    addEventListener: (_t, cb) => listeners.add(cb),
    removeEventListener: (_t, cb) => listeners.delete(cb),
    loadVoices(v) {
      voices = v;
      for (const cb of [...listeners]) cb();
    },
  };
  return synth;
}

class FakeUtterance implements UtteranceLike {
  voice: unknown = null;
  rate = 1;
  pitch = 1;
  lang = "";
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

const UK = { voiceURI: "uk-female", name: "UK Female", lang: "en-GB", localService: true };
const US = { voiceURI: "us-online", name: "US Online", lang: "en-US", localService: false };
const signal = () => new AbortController().signal;

describe("BrowserTextToSpeech (S15)", () => {
  it("lists voices, waiting for the browser to load them", async () => {
    const synth = fakeSynth();
    const tts = new BrowserTextToSpeech(synth, FakeUtterance);
    const pending = tts.voices();
    synth.loadVoices([UK, US]);
    expect(await pending).toEqual([
      { id: "uk-female", name: "UK Female", lang: "en-GB", local: true },
      { id: "us-online", name: "US Online", lang: "en-US", local: false },
    ]);
  });

  it("lists the browser's better voices first (S43)", async () => {
    const natural = { voiceURI: "libby", name: "Microsoft Libby Online (Natural)", lang: "en-GB", localService: false };
    const tts = new BrowserTextToSpeech(fakeSynth({ voices: [UK, US, natural] }), FakeUtterance);
    expect((await tts.voices()).map((v) => v.id)).toEqual(["libby", "uk-female", "us-online"]);
  });

  it("speaks with a better voice in the reply's language when none is chosen (S43)", async () => {
    const natural = { voiceURI: "libby", name: "Microsoft Libby Online (Natural)", lang: "en-GB", localService: false };
    const synth = fakeSynth({ voices: [UK, US, natural], auto: true });
    await new BrowserTextToSpeech(synth, FakeUtterance).speak("Hello.", { lang: "en-GB" }, signal());
    expect(synth.spoken[0]).toMatchObject({ voice: natural, lang: "en-GB" });
    await new BrowserTextToSpeech(synth, FakeUtterance).speak(
      "Hello.",
      { voice: "uk-female", lang: "en-GB" },
      signal(),
    );
    expect(synth.spoken[1]).toMatchObject({ voice: UK });
  });

  it("gives up waiting for voices after a moment", async () => {
    expect(await new BrowserTextToSpeech(fakeSynth(), FakeUtterance, 5).voices()).toEqual([]);
  });

  it("speaks long text piece by piece with the chosen voice, rate and pitch (clamped)", async () => {
    const synth = fakeSynth({ voices: [UK], auto: true });
    const text = Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1} of the reply.`).join(" ");
    await new BrowserTextToSpeech(synth, FakeUtterance).speak(
      text,
      { voice: "uk-female", rate: 5, pitch: 0.5 },
      signal(),
    );
    expect(synth.spoken.length).toBeGreaterThan(1);
    expect(synth.spoken.every((u) => u.text.length <= 180)).toBe(true);
    expect(synth.spoken.map((u) => u.text).join(" ")).toBe(text);
    expect(synth.spoken[0]).toMatchObject({ voice: UK, lang: "en-GB", rate: 2, pitch: 0.5 });
  });

  it("uses the language when no voice is chosen, and replaces anything already speaking", async () => {
    const synth = fakeSynth({ auto: true });
    await new BrowserTextToSpeech(synth, FakeUtterance).speak("Bonjour.", { lang: "fr-FR" }, signal());
    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.spoken[0]).toMatchObject({ lang: "fr-FR", rate: 1, pitch: 1 });
  });

  it("aborting stops speech and resolves", async () => {
    const synth = fakeSynth();
    const controller = new AbortController();
    const pending = new BrowserTextToSpeech(synth, FakeUtterance).speak("One. Two.", {}, controller.signal);
    await Promise.resolve();
    controller.abort();
    await expect(pending).resolves.toBeUndefined();
    expect(synth.cancel).toHaveBeenCalledTimes(2);
  });

  it("a real speech error rejects with a VoiceError; being interrupted does not", async () => {
    const synth = fakeSynth();
    const tts = new BrowserTextToSpeech(synth, FakeUtterance);
    const failing = tts.speak("Hello.", {}, signal());
    await Promise.resolve();
    synth.spoken[0].onerror?.({ error: "synthesis-failed" });
    await expect(failing).rejects.toBeInstanceOf(VoiceError);

    const interrupted = tts.speak("Hello.", {}, signal());
    await Promise.resolve();
    synth.spoken[1].onerror?.({ error: "interrupted" });
    await expect(interrupted).resolves.toBeUndefined();
  });

  it("is unsupported without speechSynthesis", async () => {
    const tts = new BrowserTextToSpeech(undefined, undefined);
    expect(tts.isSupported()).toBe(false);
    expect(await tts.voices()).toEqual([]);
    await expect(tts.speak("x", {}, signal())).rejects.toMatchObject({ code: "unsupported" });
  });
});

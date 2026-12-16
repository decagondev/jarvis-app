// Shared contract for every server TextToSpeech adapter (Liskov), over a scripted backend.
import { expect, it } from "vitest";
import { SpeechError, type TextToSpeech } from "../../../shared/ports/speech";
import type { SttFailure } from "./speech-to-text.contract";

/** What the backend received for one synthesis. */
export type TtsCall = { text: string; voice: string; model: string; speed?: number };

export interface TtsHarness {
  make(): TextToSpeech;
  /** The next call answers with these audio bytes. */
  succeed(audio: Uint8Array): void;
  fail(kind: SttFailure): void;
  hang(): void;
  lastCall(): TtsCall | undefined;
}

async function bytesOf(stream: ReadableStream<Uint8Array>) {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function textToSpeechContract(opts: {
  harness: () => TtsHarness;
  voice: string;
  model: string;
  /** What a requested speed of 9 becomes after the adapter clamps it (undefined if speed isn't sent). */
  clampedFast: number | undefined;
  failures: readonly SttFailure[];
  secret?: string;
}) {
  const signal = () => new AbortController().signal;
  const AUDIO = new Uint8Array([0xff, 0xfb, 0x90, 0x44, 1, 2, 3, 4]);

  it("streams the provider's audio back as audio/*", async () => {
    const h = opts.harness();
    h.succeed(AUDIO);
    const out = await h.make().synthesize("Hello.", { model: opts.model, voice: opts.voice }, signal());
    expect(out.contentType).toMatch(/^audio\//);
    expect(await bytesOf(out.stream)).toEqual(AUDIO);
  });

  it("sends the text, voice and model, with the speed clamped to what the provider allows", async () => {
    const h = opts.harness();
    h.succeed(AUDIO);
    await h.make().synthesize("Read this.", { model: opts.model, voice: opts.voice, speed: 9 }, signal());
    expect(h.lastCall()).toEqual({ text: "Read this.", voice: opts.voice, model: opts.model, speed: opts.clampedFast });
  });

  for (const kind of opts.failures) {
    it(`maps a ${kind} failure to a SpeechError that is safe to show`, async () => {
      const h = opts.harness();
      h.fail(kind);
      const error = await h
        .make()
        .synthesize("Hi.", { model: opts.model, voice: opts.voice }, signal())
        .catch((e) => e);
      expect(error).toBeInstanceOf(SpeechError);
      expect(error.error.kind).toBe(kind);
      if (opts.secret) expect(JSON.stringify(error.error)).not.toContain(opts.secret);
    });
  }

  it("aborting rejects with an AbortError, not a provider error", async () => {
    const h = opts.harness();
    h.hang();
    const controller = new AbortController();
    const pending = h.make().synthesize("Hi.", { model: opts.model, voice: opts.voice }, controller.signal);
    controller.abort();
    const error = await pending.catch((e) => e);
    expect(error).not.toBeInstanceOf(SpeechError);
    expect(error.name).toBe("AbortError");
  });
}

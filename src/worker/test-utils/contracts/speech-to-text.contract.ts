// Shared contract for every server SpeechToText adapter (Liskov): run against each engine over a
// scripted backend, so the /api/stt route never needs to know which adapter it has.
import { expect, it } from "vitest";
import type { ProviderErrorKind } from "../../../shared/errors";
import { SpeechError, type SpeechToText, type Transcript } from "../../../shared/ports/speech";

export type SttFailure = Extract<ProviderErrorKind, "auth" | "rate_limit" | "upstream" | "network">;

/** A scripted backend for one adapter: what its next call returns, and what the last call sent. */
export interface SttHarness {
  make(): SpeechToText;
  succeed(body: unknown): void;
  fail(kind: SttFailure): void;
  hang(): void;
  lastCall(): { audioBytes: number; language: string | undefined } | undefined;
}

export function speechToTextContract(opts: {
  harness: () => SttHarness;
  fixture: unknown;
  expected: Transcript;
  /** Failure kinds this backend can produce (a keyless binding cannot reject a key). */
  failures: readonly SttFailure[];
  secret?: string;
}) {
  const audio = new Uint8Array(4096).map((_, i) => i % 251).buffer;
  const signal = () => new AbortController().signal;

  it("returns the transcript: trimmed text, ISO language and duration", async () => {
    const h = opts.harness();
    h.succeed(opts.fixture);
    expect(await h.make().transcribe(audio, { mimeType: "audio/webm" }, signal())).toEqual(opts.expected);
  });

  it("sends the whole recording, with the language only when one is given", async () => {
    const h = opts.harness();
    h.succeed(opts.fixture);
    await h.make().transcribe(audio, { mimeType: "audio/webm;codecs=opus", language: "fr" }, signal());
    expect(h.lastCall()).toEqual({ audioBytes: 4096, language: "fr" });
    h.succeed(opts.fixture);
    await h.make().transcribe(audio, { mimeType: "audio/ogg" }, signal());
    expect(h.lastCall()?.language).toBeUndefined();
  });

  it("reports nothing heard as empty text rather than an error", async () => {
    const h = opts.harness();
    h.succeed({ text: "   " });
    expect((await h.make().transcribe(audio, { mimeType: "audio/wav" }, signal())).text).toBe("");
  });

  for (const kind of opts.failures) {
    it(`maps a ${kind} failure to a SpeechError that is safe to show`, async () => {
      const h = opts.harness();
      h.fail(kind);
      const error = await h
        .make()
        .transcribe(audio, { mimeType: "audio/webm" }, signal())
        .catch((e) => e);
      expect(error).toBeInstanceOf(SpeechError);
      expect(error.error.kind).toBe(kind);
      if (opts.secret) expect(JSON.stringify(error.error)).not.toContain(opts.secret);
      expect(error.message).not.toMatch(/internal detail/);
    });
  }

  it("aborting rejects with an AbortError, not a provider error", async () => {
    const h = opts.harness();
    h.hang();
    const controller = new AbortController();
    const pending = h.make().transcribe(audio, { mimeType: "audio/webm" }, controller.signal);
    controller.abort();
    const error = await pending.catch((e) => e);
    expect(error).not.toBeInstanceOf(SpeechError);
    expect(error.name).toBe("AbortError");
  });
}

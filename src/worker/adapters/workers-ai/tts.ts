// Text-to-speech on Workers AI (Deepgram Aura) through the `AI` binding: no key.
import { FRIENDLY_ERRORS } from "../../../shared/errors";
import { SpeechError, type TextToSpeech } from "../../../shared/ports/speech";
import type { AiLike } from "./stt";

/** The binding may answer with a stream, raw bytes, or `{ audio: base64 }`, depending on the model. */
function toStream(out: unknown): ReadableStream<Uint8Array> | null {
  if (out instanceof ReadableStream) return out as ReadableStream<Uint8Array>;
  const bytes =
    out instanceof Uint8Array
      ? out
      : out instanceof ArrayBuffer
        ? new Uint8Array(out)
        : typeof (out as { audio?: unknown })?.audio === "string"
          ? Uint8Array.from(atob((out as { audio: string }).audio), (c) => c.charCodeAt(0))
          : null;
  if (!bytes || bytes.byteLength === 0) return null;
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export function createWorkersAiTextToSpeech(opts: { ai: AiLike | undefined }): TextToSpeech {
  return {
    async synthesize(text, { model, voice }, signal) {
      if (!opts.ai)
        throw new SpeechError({ kind: "upstream", message: "Workers AI is not set up for this deployment." });
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      let out: unknown;
      try {
        out = await Promise.race([
          opts.ai.run(model, { text, speaker: voice, encoding: "mp3" }),
          new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError"))),
          ),
        ]);
      } catch (error) {
        if (signal.aborted) throw error;
        throw new SpeechError({ kind: "upstream", message: FRIENDLY_ERRORS.upstream });
      }
      const stream = toStream(out);
      if (!stream) throw new SpeechError({ kind: "upstream", message: FRIENDLY_ERRORS.upstream });
      return { stream, contentType: "audio/mpeg" };
    },
  };
}

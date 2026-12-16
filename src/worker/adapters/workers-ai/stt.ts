// Speech-to-text on Cloudflare Workers AI (Whisper) through the `AI` binding: no API key, billed to the
// Cloudflare account that runs Jarvis.
import { FRIENDLY_ERRORS } from "../../../shared/errors";
import { num, str } from "../../../shared/llm/http/get-json";
import { SpeechError, type SpeechToText } from "../../../shared/ports/speech";
import { isoLanguage } from "../openai-compatible/stt";

/** The slice of the Workers AI binding this adapter uses, so tests can supply a fake. */
export interface AiLike {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  // Chunked: String.fromCharCode with a whole recording as arguments would overflow the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function createWorkersAiSpeechToText(opts: { ai: AiLike | undefined; model: string }): SpeechToText {
  return {
    async transcribe(audio, { language }, signal) {
      const ai = opts.ai;
      if (!ai) {
        throw new SpeechError({ kind: "upstream", message: "Workers AI is not set up for this deployment." });
      }
      if (signal.aborted) throw new DOMException("The transcription was cancelled.", "AbortError");
      const input = { audio: toBase64(audio), ...(language ? { language } : {}) };
      let out: Record<string, unknown>;
      try {
        // The binding takes no signal, so an abort stops waiting for it rather than cancelling the run.
        out = (await Promise.race([
          ai.run(opts.model, input),
          new Promise((_, reject) =>
            signal.addEventListener("abort", () =>
              reject(new DOMException("The transcription was cancelled.", "AbortError")),
            ),
          ),
        ])) as Record<string, unknown>;
      } catch (error) {
        if (signal.aborted) throw error;
        throw new SpeechError({ kind: "upstream", message: FRIENDLY_ERRORS.upstream });
      }
      const info = (out?.transcription_info ?? {}) as Record<string, unknown>;
      return {
        text: (str(out?.text) ?? "").trim(),
        language: isoLanguage(info.language),
        durationSec: num(info.duration),
      };
    },
  };
}

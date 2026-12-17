// Groq text-to-speech: Canopy Labs' Orpheus voices over Groq's OpenAI-style `POST /audio/speech`, with the
// key of the user's Groq connection. Orpheus answers in WAV only, takes at most 200 characters a request and
// has no speed setting, so longer text is spoken in pieces (a few at a time) and joined into one WAV (S43).
import { joinUrl } from "../../../shared/llm/http/url";
import { SpeechError, type TextToSpeech } from "../../../shared/ports/speech";
import { splitForSpeech } from "../../../shared/speech/split";
import { postForAudio } from "../http/audio-request";
import type { FetchLike } from "../http/test-request";
import { joinWav } from "./wav";

/** Groq refuses longer input. */
export const GROQ_TTS_MAX_CHARS = 200;
/** Pieces requested at once, to start sooner without tripping Groq's rate limit. */
const AT_ONCE = 3;

export function createGroqTextToSpeech(opts: {
  baseUrl: string;
  apiKey: string | null;
  fetch: FetchLike;
}): TextToSpeech {
  const one = (input: string, model: string, voice: string, signal: AbortSignal) => {
    const headers = new Headers();
    if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
    return postForAudio(
      opts.fetch,
      joinUrl(opts.baseUrl, "/audio/speech"),
      headers,
      { model, input, voice, response_format: "wav" },
      signal,
      "audio/wav",
    );
  };
  return {
    async synthesize(text, { model, voice }, signal) {
      const pieces = splitForSpeech(text, GROQ_TTS_MAX_CHARS);
      if (pieces.length <= 1) return one(text, model, voice, signal);
      const audio: Uint8Array[] = new Array(pieces.length);
      let next = 0;
      const worker = async () => {
        while (next < pieces.length) {
          const i = next++;
          const { stream } = await one(pieces[i], model, voice, signal);
          audio[i] = new Uint8Array(await new Response(stream).arrayBuffer());
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, pieces.length) }, worker));
      let joined: Uint8Array;
      try {
        joined = joinWav(audio);
      } catch {
        throw new SpeechError({ kind: "upstream", message: "Groq sent audio Jarvis couldn't read." });
      }
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue(joined);
            controller.close();
          },
        }),
        contentType: "audio/wav",
      };
    },
  };
}

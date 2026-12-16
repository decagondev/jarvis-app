// Text-to-speech over the OpenAI audio API (`POST /audio/speech`), streamed back as MP3.
import { joinUrl } from "../../../shared/llm/http/url";
import type { TextToSpeech } from "../../../shared/ports/speech";
import { clampSpeed, TTS_ENGINES } from "../../../shared/speech/tts-engines";
import { postForAudio } from "../http/audio-request";
import type { FetchLike } from "../http/test-request";

export function createOpenAITextToSpeech(opts: {
  baseUrl: string;
  apiKey: string | null;
  fetch: FetchLike;
}): TextToSpeech {
  return {
    synthesize(text, { model, voice, speed }, signal) {
      const headers = new Headers();
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      return postForAudio(
        opts.fetch,
        joinUrl(opts.baseUrl, "/audio/speech"),
        headers,
        { model, input: text, voice, response_format: "mp3", speed: clampSpeed(TTS_ENGINES.openai, speed) },
        signal,
      );
    },
  };
}

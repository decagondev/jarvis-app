// ElevenLabs: streamed text-to-speech, the account's voice library, and a connection test. Auth is the
// `xi-api-key` header. Voice ids are checked before they go into a URL path.
import { FRIENDLY_ERRORS } from "../../../shared/errors";
import { asArray, getJson, str } from "../../../shared/llm/http/get-json";
import { joinUrl } from "../../../shared/llm/http/url";
import type { ConnectionTester } from "../../../shared/ports/connection-tester";
import { CatalogError } from "../../../shared/ports/models";
import { SpeechError, type TextToSpeech, type VoiceCatalog } from "../../../shared/ports/speech";
import { clampSpeed, ELEVENLABS_VOICE_ID, TTS_ENGINES } from "../../../shared/speech/tts-engines";
import { postForAudio } from "../http/audio-request";
import { type FetchLike, runTestRequest } from "../http/test-request";

type Opts = { baseUrl: string; apiKey: string | null; fetch: FetchLike };

const keyHeaders = (apiKey: string | null) => {
  const h = new Headers({ accept: "application/json" });
  if (apiKey) h.set("xi-api-key", apiKey);
  return h;
};

export function createElevenLabsTextToSpeech(opts: Opts): TextToSpeech {
  return {
    synthesize(text, { model, voice, speed }, signal) {
      if (!ELEVENLABS_VOICE_ID.test(voice)) {
        return Promise.reject(
          new SpeechError({ kind: "bad_request", message: "Choose one of your ElevenLabs voices." }),
        );
      }
      const headers = keyHeaders(opts.apiKey);
      headers.set("accept", "audio/mpeg");
      return postForAudio(
        opts.fetch,
        joinUrl(opts.baseUrl, `/text-to-speech/${voice}/stream?output_format=mp3_44100_128`),
        headers,
        { text, model_id: model, voice_settings: { speed: clampSpeed(TTS_ENGINES.elevenlabs, speed) } },
        signal,
      );
    },
  };
}

export function createElevenLabsVoices(opts: Opts): VoiceCatalog {
  return {
    async voices(signal) {
      let json: unknown;
      try {
        json = await getJson(opts.fetch, joinUrl(opts.baseUrl, "/voices"), keyHeaders(opts.apiKey), signal);
      } catch (error) {
        const kind = error instanceof CatalogError && error.kind === "auth" ? "auth" : "upstream";
        throw new SpeechError({ kind, message: FRIENDLY_ERRORS[kind] });
      }
      return asArray((json as { voices?: unknown })?.voices).flatMap((v) => {
        const id = str(v.voice_id);
        if (!id || !ELEVENLABS_VOICE_ID.test(id)) return [];
        const labels = (v.labels ?? {}) as Record<string, unknown>;
        return [{ id, name: str(v.name) ?? id, accent: str(labels.accent) }];
      });
    },
  };
}

/** A cheap authenticated GET: the voice list. */
export function createElevenLabsTester(opts: Opts): ConnectionTester {
  return {
    test: (signal) => runTestRequest(opts.fetch, joinUrl(opts.baseUrl, "/voices"), keyHeaders(opts.apiKey), signal),
  };
}

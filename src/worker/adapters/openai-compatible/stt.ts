// Speech-to-text over the OpenAI audio API (`POST /audio/transcriptions`), which Groq also implements.
import { FRIENDLY_ERRORS, providerErrorFromHttp } from "../../../shared/errors";
import { num, str } from "../../../shared/llm/http/get-json";
import { type FetchLike, joinUrl } from "../../../shared/llm/http/url";
import { SpeechError, type SpeechToText } from "../../../shared/ports/speech";
import { STT_AUDIO_TYPES, sttAudioType } from "../../../shared/speech/stt-engines";

export const STT_TIMEOUT_MS = 60_000;

/** Whisper's verbose output names the language ("english"); the port reports ISO 639-1 codes. */
const LANGUAGE_NAMES: Record<string, string> = {
  english: "en",
  spanish: "es",
  french: "fr",
  german: "de",
  italian: "it",
  portuguese: "pt",
  dutch: "nl",
  polish: "pl",
  hindi: "hi",
  japanese: "ja",
  chinese: "zh",
};

export function isoLanguage(v: unknown): string | undefined {
  const s = str(v)?.trim().toLowerCase();
  if (!s) return undefined;
  if (/^[a-z]{2}$/.test(s)) return s;
  return LANGUAGE_NAMES[s];
}

const aborted = () => new DOMException("The transcription was cancelled.", "AbortError");

export function createOpenAICompatibleSpeechToText(opts: {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  fetch: FetchLike;
}): SpeechToText {
  return {
    async transcribe(audio, { mimeType, language }, signal) {
      const type = sttAudioType(mimeType) ?? "audio/webm";
      const form = new FormData();
      form.append("file", new Blob([audio], { type }), `speech.${STT_AUDIO_TYPES[type]}`);
      form.append("model", opts.model);
      // Only Whisper models return language and duration (verbose_json); the newer ones accept json only.
      form.append("response_format", /whisper/i.test(opts.model) ? "verbose_json" : "json");
      if (language) form.append("language", language);
      const headers = new Headers();
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);

      let res: Response;
      try {
        res = await opts.fetch(joinUrl(opts.baseUrl, "/audio/transcriptions"), {
          method: "POST",
          headers,
          body: form,
          redirect: "manual",
          signal: AbortSignal.any([signal, AbortSignal.timeout(STT_TIMEOUT_MS)]),
        });
      } catch {
        if (signal.aborted) throw aborted();
        throw new SpeechError({ kind: "network", message: FRIENDLY_ERRORS.network });
      }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new SpeechError(providerErrorFromHttp(res.status, body));
      }
      let json: Record<string, unknown>;
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        throw new SpeechError({ kind: "upstream", message: FRIENDLY_ERRORS.upstream });
      }
      return {
        text: (str(json.text) ?? "").trim(),
        language: isoLanguage(json.language),
        durationSec: num(json.duration),
      };
    },
  };
}

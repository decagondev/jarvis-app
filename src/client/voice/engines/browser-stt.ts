// Speech-to-text on the Web Speech API (Chrome, Edge, Safari). Free and keyless; Chrome sends the audio to
// its own speech service, so results need a network connection.
import { type SpeechToTextEngine, type SpeechToTextHandlers, VoiceError, type VoiceErrorCode } from "../ports";

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { readonly transcript: string };
}

/** The slice of SpeechRecognition this engine uses, so tests can supply a fake. */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type RecognitionConstructor = new () => RecognitionLike;

export function browserRecognition(scope: object = globalThis): RecognitionConstructor | undefined {
  const s = scope as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return s.SpeechRecognition ?? s.webkitSpeechRecognition;
}

const ERRORS: Record<string, VoiceErrorCode> = {
  "not-allowed": "not-allowed",
  "service-not-allowed": "not-allowed",
  "audio-capture": "no-microphone",
  "no-speech": "no-speech",
  network: "network",
  "language-not-supported": "unsupported",
};

export class BrowserSpeechToText implements SpeechToTextEngine {
  readonly id = "browser";
  readonly label = "this browser's speech recognition";

  constructor(private readonly Recognition: RecognitionConstructor | undefined = browserRecognition()) {}

  isSupported() {
    return Boolean(this.Recognition);
  }

  start(opts: { language?: string }, h: SpeechToTextHandlers) {
    if (!this.Recognition) throw new VoiceError("unsupported");
    const r = new this.Recognition();
    r.continuous = true;
    r.interimResults = true;
    r.lang = opts.language ?? globalThis.navigator?.language ?? "en-GB";
    let aborted = false;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      h.onEnd();
    };

    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) h.onFinal(result[0].transcript);
        else interim += result[0].transcript;
      }
      if (interim) h.onInterim(interim);
    };
    r.onerror = (e) => {
      if (aborted || e.error === "aborted") return;
      h.onError(new VoiceError(ERRORS[e.error] ?? "failed"));
    };
    r.onend = end;

    try {
      r.start();
    } catch {
      h.onError(new VoiceError("failed"));
      end();
    }
    return {
      stop: () => r.stop(),
      abort: () => {
        aborted = true;
        r.abort();
      },
    };
  }
}

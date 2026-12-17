// Text-to-speech on the Web Speech API (speechSynthesis). Free, keyless and available in every major
// browser; the voices are whatever the device and browser provide.

import { splitForSpeech } from "../../../shared/speech/split";
import { type SpeakOptions, type TextToSpeechEngine, VoiceError, type VoiceOption } from "../ports";
import { preferredVoice, rankVoices } from "../voice-quality";

/** The slices of speechSynthesis and SpeechSynthesisUtterance this engine uses, so tests can fake them. */
export interface SynthLike {
  getVoices(): { voiceURI: string; name: string; lang: string; localService: boolean }[];
  speak(u: UtteranceLike): void;
  cancel(): void;
  addEventListener(type: "voiceschanged", cb: () => void): void;
  removeEventListener(type: "voiceschanged", cb: () => void): void;
}
export interface UtteranceLike {
  text: string;
  voice: unknown;
  rate: number;
  pitch: number;
  lang: string;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
export type UtteranceConstructor = new (text: string) => UtteranceLike;

/** Chrome stops reading an utterance after roughly 15 seconds, so text is spoken in short pieces. */
const PIECE = 180;
const clamp = (v: number | undefined, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export class BrowserTextToSpeech implements TextToSpeechEngine {
  readonly id = "browser";
  readonly label = "this browser's voices";

  constructor(
    private readonly synth: SynthLike | undefined = (globalThis as { speechSynthesis?: SynthLike }).speechSynthesis,
    private readonly Utterance: UtteranceConstructor | undefined = (
      globalThis as { SpeechSynthesisUtterance?: UtteranceConstructor }
    ).SpeechSynthesisUtterance,
    private readonly voicesTimeoutMs = 1500,
  ) {}

  isSupported() {
    return Boolean(this.synth && this.Utterance);
  }

  /** Chrome loads its voice list after start-up; wait briefly for it. */
  async voices(): Promise<VoiceOption[]> {
    const synth = this.synth;
    if (!synth) return [];
    let list = synth.getVoices();
    if (list.length === 0) {
      list = await new Promise((resolve) => {
        const done = () => {
          synth.removeEventListener("voiceschanged", done);
          clearTimeout(timer);
          resolve(synth.getVoices());
        };
        const timer = setTimeout(done, this.voicesTimeoutMs);
        synth.addEventListener("voiceschanged", done);
      });
    }
    return rankVoices(list).map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, local: v.localService }));
  }

  async speak(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<void> {
    const synth = this.synth;
    const Utterance = this.Utterance;
    if (!synth || !Utterance) throw new VoiceError("unsupported", "This browser can't speak replies.");
    // Anything still being said (another reply, a preview) is replaced.
    synth.cancel();
    if (signal.aborted) return;
    // No voice chosen: a better one in the reply's language (S43), else the browser's default for it.
    const all = synth.getVoices();
    const voice = opts.voice
      ? all.find((v) => v.voiceURI === opts.voice)
      : preferredVoice(all, opts.lang ?? globalThis.navigator?.language);
    const stop = () => synth.cancel();
    signal.addEventListener("abort", stop);
    try {
      for (const piece of splitForSpeech(text, PIECE)) {
        if (signal.aborted) return;
        await new Promise<void>((resolve, reject) => {
          const u = new Utterance(piece);
          if (voice) u.voice = voice;
          u.lang = voice?.lang ?? opts.lang ?? "";
          u.rate = clamp(opts.rate, 0.5, 2, 1);
          u.pitch = clamp(opts.pitch, 0, 2, 1);
          u.onend = () => resolve();
          u.onerror = (e) =>
            // Cancelling (a stop, or another reply starting) is not a failure.
            e.error === "interrupted" || e.error === "canceled"
              ? resolve()
              : reject(new VoiceError("failed", "The reply couldn't be read aloud."));
          signal.addEventListener("abort", () => resolve(), { once: true });
          synth.speak(u);
        });
      }
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }
}

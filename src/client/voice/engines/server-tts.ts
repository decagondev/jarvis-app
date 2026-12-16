// Text-to-speech on the server: posts each sentence to /api/tts, which speaks it with the engine, voice and
// key chosen in Voice settings, and plays the audio that comes back through Web Audio. Sentences are fetched
// and decoded ahead, and each is scheduled to start exactly where the previous one ends (S16, S17).
import { splitForSpeech } from "../../../shared/speech/speakable";
import { type SpeakOptions, type SpeechClip, type TextToSpeechEngine, VoiceError, type VoiceOption } from "../ports";
import { SpeechQueue } from "../speech-queue";

export type SpeechApi = {
  speak(body: { text: string; voice?: string }, signal: AbortSignal): Promise<Response>;
  voices(signal?: AbortSignal): Promise<Response>;
};

/** Plays one clip; resolves when it ends or `signal` aborts (which stops it). */
export type PlayAudio = (audio: Blob, signal: AbortSignal) => Promise<void>;

/** Where decoded audio plays. Web Audio where the browser has it, an <audio> element otherwise. */
export interface AudioOut {
  /** Decodes audio now, so playing it later can start at once. */
  load(audio: Blob): Promise<PlayAudioClip>;
  unlock(): void;
  /** How loud the output is right now, 0–1. */
  level(): number;
}
export type PlayAudioClip = (signal: AbortSignal) => Promise<void>;

const api: SpeechApi = {
  speak: (body, signal) =>
    fetch("/api/tts", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      signal,
    }),
  voices: (signal) => fetch("/api/tts/voices", { credentials: "same-origin", signal }),
};

export const playWithAudioElement: PlayAudio = (audio, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return resolve();
    const url = URL.createObjectURL(audio);
    const el = new Audio(url);
    const done = (error?: VoiceError) => {
      signal.removeEventListener("abort", onAbort);
      el.pause();
      el.removeAttribute("src");
      URL.revokeObjectURL(url);
      error ? reject(error) : resolve();
    };
    const onAbort = () => done();
    signal.addEventListener("abort", onAbort);
    el.onended = () => done();
    el.onerror = () => done(new VoiceError("failed", "The reply couldn't be played."));
    el.play().catch(() =>
      done(new VoiceError("failed", "The browser blocked playback. Click Read aloud on the reply to hear it.")),
    );
  });

/** Hand over to the next clip this long before the current one ends, so it can be scheduled seamlessly. */
const HANDOVER_MS = 120;

type AudioContextLike = AudioContext;

/**
 * Web Audio output. One context for the page, created on first use (or unlocked from a click). Each clip is
 * scheduled at the end time of the clip before it, so consecutive sentences play without a gap.
 */
export function createWebAudioOut(
  make: () => AudioContextLike | null = () => {
    const AC =
      globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return AC ? new AC() : null;
  },
): AudioOut {
  let ctx: AudioContextLike | null | undefined;
  let analyser: AnalyserNode | null = null;
  let samples: Uint8Array<ArrayBuffer> | null = null;
  let endsAt = 0;
  const context = () => {
    if (ctx === undefined) {
      ctx = make();
      // Everything plays through one analyser, so the orb can follow the voice.
      analyser = ctx?.createAnalyser?.() ?? null;
      if (ctx && analyser) {
        analyser.fftSize = 256;
        analyser.connect(ctx.destination);
        samples = new Uint8Array(analyser.fftSize);
      }
    }
    return ctx;
  };
  return {
    level() {
      if (!analyser || !samples) return 0;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += ((v - 128) / 128) ** 2;
      return Math.min(1, Math.sqrt(sum / samples.length) * 3);
    },
    unlock() {
      const c = context();
      if (c?.state === "suspended") void c.resume();
    },
    async load(audio) {
      const c = context();
      if (!c) return (signal) => playWithAudioElement(audio, signal);
      const buffer = await c.decodeAudioData(await audio.arrayBuffer());
      return (signal) =>
        new Promise<void>((resolve) => {
          if (signal.aborted) return resolve();
          if (c.state === "suspended") void c.resume();
          const source = c.createBufferSource();
          source.buffer = buffer;
          source.connect(analyser ?? c.destination);
          const at = Math.max(c.currentTime, endsAt);
          endsAt = at + buffer.duration;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", stop);
            resolve();
          };
          const stop = () => {
            try {
              source.stop();
            } catch {
              // Already stopped.
            }
            endsAt = 0;
            finish();
          };
          source.onended = finish;
          signal.addEventListener("abort", stop);
          source.start(at);
          // Resolve just before the end so the queue schedules the next clip at `endsAt`, not after a gap. The
          // abort listener stays until `onended`, so a stop still silences this clip's last moment.
          timer = setTimeout(resolve, Math.max(0, (endsAt - c.currentTime) * 1000 - HANDOVER_MS));
        });
    },
  };
}

/** Pieces for `speak` (Read aloud of a whole reply); the server accepts up to 4000 characters. */
const PIECE = 600;

async function failure(res: Response): Promise<VoiceError> {
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (res.status === 503 || res.status === 409 || res.status === 401 || !body.message) {
    return new VoiceError("failed", "Spoken replies from the server aren't available right now. Try again later.");
  }
  return new VoiceError("failed", body.message);
}

export class ServerTextToSpeech implements TextToSpeechEngine {
  readonly id = "server";
  readonly label = "voices on the server";

  constructor(
    private readonly http: SpeechApi = api,
    private readonly out: AudioOut = createWebAudioOut(),
    private readonly canPlay: () => boolean = () => typeof globalThis.Audio === "function",
  ) {}

  isSupported() {
    return this.canPlay();
  }

  unlock() {
    this.out.unlock();
  }

  outputLevel() {
    return this.out.level();
  }

  async voices(): Promise<VoiceOption[]> {
    const res = await this.http.voices().catch(() => null);
    if (!res?.ok) return [];
    const { voices } = (await res.json()) as { voices: { id: string; name: string; accent?: string }[] };
    return voices.map((v) => ({ id: v.id, name: v.name, lang: v.accent ?? "", local: false }));
  }

  async prepare(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<SpeechClip> {
    let res: Response;
    try {
      res = await this.http.speak({ text, ...(opts.voice ? { voice: opts.voice } : {}) }, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      throw new VoiceError("network", "Couldn't reach the server to read the reply aloud.");
    }
    if (!res.ok) throw await failure(res);
    const play = await this.out.load(await res.blob()).catch(() => {
      throw new VoiceError("failed", "The reply's audio couldn't be played.");
    });
    return { play };
  }

  /** Speaks a whole text: pieces fetched ahead and played back to back. */
  async speak(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    let failed: unknown = null;
    const queue = new SpeechQueue(this, opts, { onError: (e) => (failed = e) }, 1);
    const stop = () => queue.cancel();
    signal.addEventListener("abort", stop);
    try {
      for (const piece of splitForSpeech(text, PIECE)) queue.push(piece);
      queue.end();
      await queue.done;
    } finally {
      signal.removeEventListener("abort", stop);
    }
    if (failed && !signal.aborted) throw failed;
  }
}

// Text-to-speech on the server: posts each piece of a reply to /api/tts, which speaks it with the engine,
// voice and key chosen in Voice settings, and plays the audio that comes back. The next piece is fetched
// while the current one plays, so long replies read on without gaps.
import { splitForSpeech } from "../../../shared/speech/speakable";
import { type SpeakOptions, type TextToSpeechEngine, VoiceError, type VoiceOption } from "../ports";

export type SpeechApi = {
  speak(body: { text: string; voice?: string }, signal: AbortSignal): Promise<Response>;
  voices(signal?: AbortSignal): Promise<Response>;
};

/** Plays one clip; resolves when it ends or `signal` aborts (which stops it). */
export type PlayAudio = (audio: Blob, signal: AbortSignal) => Promise<void>;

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

/** Pieces small enough to start speaking quickly; the server accepts up to 4000 characters. */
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
    private readonly play: PlayAudio = playWithAudioElement,
    private readonly canPlay: () => boolean = () => typeof globalThis.Audio === "function",
  ) {}

  isSupported() {
    return this.canPlay();
  }

  async voices(): Promise<VoiceOption[]> {
    const res = await this.http.voices().catch(() => null);
    if (!res?.ok) return [];
    const { voices } = (await res.json()) as { voices: { id: string; name: string; accent?: string }[] };
    return voices.map((v) => ({ id: v.id, name: v.name, lang: v.accent ?? "", local: false }));
  }

  async speak(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<void> {
    const fetchPiece = async (piece: string): Promise<Blob> => {
      const res = await this.http.speak({ text: piece, ...(opts.voice ? { voice: opts.voice } : {}) }, signal);
      if (!res.ok) throw await failure(res);
      return res.blob();
    };
    const pieces = splitForSpeech(text, PIECE);
    try {
      let next = pieces.length ? fetchPiece(pieces[0]) : null;
      for (let i = 0; next; i++) {
        const audio = await next;
        // Fetch the following piece while this one plays; a failure surfaces when it's needed.
        next = i + 1 < pieces.length ? fetchPiece(pieces[i + 1]) : null;
        next?.catch(() => {});
        if (signal.aborted) return;
        await this.play(audio, signal);
        if (signal.aborted) return;
      }
    } catch (e) {
      if (signal.aborted) return;
      throw e instanceof VoiceError
        ? e
        : new VoiceError("network", "Couldn't reach the server to read the reply aloud.");
    }
  }
}

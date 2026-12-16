// Speech-to-text on the server: records while the session is open, then posts the recording to
// /api/stt, which transcribes it with the engine and key chosen in Voice settings. Works in any browser
// that can record, so it is also the fallback where the browser has no recognition of its own.
import { type AudioRecorder, type SpeechToTextEngine, type SpeechToTextHandlers, VoiceError } from "../ports";

export type PostAudio = (audio: Blob, signal: AbortSignal) => Promise<Response>;

const postToApi: PostAudio = (audio, signal) =>
  fetch("/api/stt", {
    method: "POST",
    body: audio,
    headers: { "content-type": audio.type || "audio/webm" },
    credentials: "same-origin",
    signal,
  });

/** What the user sees when the server could not transcribe: the server's own message where it has one. */
async function failure(res: Response): Promise<VoiceError> {
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (res.status === 503 || res.status === 409 || !body.message) {
    return new VoiceError("failed", "Speech-to-text on the server isn't available right now. Try again later.");
  }
  return new VoiceError("failed", body.message);
}

export class ServerSpeechToText implements SpeechToTextEngine {
  readonly id = "server";
  readonly label = "speech-to-text on the server";

  constructor(
    private readonly recorder: AudioRecorder,
    private readonly post: PostAudio = postToApi,
    private readonly canRecord: () => boolean = () => typeof globalThis.MediaRecorder === "function",
  ) {}

  isSupported() {
    return this.recorder.isSupported() && this.canRecord();
  }

  start(_opts: { language?: string }, h: SpeechToTextHandlers) {
    const controller = new AbortController();
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      h.onEnd();
    };
    return {
      stop: () => {
        void (async () => {
          try {
            // The recorder was started by the voice controls; stopping it hands over the recording.
            const audio = await this.recorder.stop();
            if (!audio || audio.size === 0 || controller.signal.aborted) return;
            const res = await this.post(audio, controller.signal);
            if (!res.ok) return h.onError(await failure(res));
            const { text } = (await res.json()) as { text?: string };
            if (text?.trim()) h.onFinal(text);
          } catch {
            if (!controller.signal.aborted) h.onError(new VoiceError("network"));
          } finally {
            end();
          }
        })();
      },
      abort: () => {
        controller.abort();
        void this.recorder.stop();
        end();
      },
    };
  }
}

// Microphone capture with getUserMedia and MediaRecorder, plus an input level from a Web Audio analyser.
// The microphone is released (every track stopped) whenever recording stops, so the browser's
// "recording" indicator goes away the moment the user lets go.
import { type AudioRecorder, VoiceError, type VoiceErrorCode } from "../ports";

export interface MediaDeps {
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  MediaRecorder?: new (stream: MediaStream) => MediaRecorder;
  AudioContext?: new () => AudioContext;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

function browserDeps(): MediaDeps {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: new () => AudioContext };
  const media = g.navigator?.mediaDevices;
  return {
    getUserMedia: media?.getUserMedia ? (c) => media.getUserMedia(c) : undefined,
    MediaRecorder: g.MediaRecorder,
    AudioContext: g.AudioContext ?? g.webkitAudioContext,
    requestFrame: g.requestAnimationFrame?.bind(g),
    cancelFrame: g.cancelAnimationFrame?.bind(g),
  };
}

const MEDIA_ERRORS: Record<string, VoiceErrorCode> = {
  NotAllowedError: "not-allowed",
  SecurityError: "not-allowed",
  NotFoundError: "no-microphone",
  OverconstrainedError: "no-microphone",
  NotReadableError: "no-microphone",
};

export function toVoiceError(error: unknown): VoiceError {
  if (error instanceof VoiceError) return error;
  const name = (error as { name?: string } | null)?.name ?? "";
  return new VoiceError(MEDIA_ERRORS[name] ?? "failed");
}

/** Root-mean-square of 8-bit time-domain samples, scaled so normal speech fills most of 0–1. */
export function levelOf(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const v of samples) {
    const x = (v - 128) / 128;
    sum += x * x;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}

export class MediaRecorderAudioRecorder implements AudioRecorder {
  private media: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private audio: AudioContext | null = null;
  private frame: number | null = null;

  constructor(private readonly deps: MediaDeps = browserDeps()) {}

  isSupported() {
    return Boolean(this.deps.getUserMedia);
  }

  /** The microphone stream while capturing (S19: the voice activity detector listens to it). */
  stream() {
    return this.media;
  }

  async start(opts: { onLevel?: (level: number) => void } = {}) {
    if (!this.deps.getUserMedia) throw new VoiceError("unsupported");
    if (this.media) return;
    try {
      this.media = await this.deps.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      throw toVoiceError(error);
    }
    if (this.deps.MediaRecorder) {
      this.chunks = [];
      this.recorder = new this.deps.MediaRecorder(this.media);
      this.recorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.chunks.push(e.data);
      };
      this.recorder.start();
    }
    if (opts.onLevel) this.meter(this.media, opts.onLevel);
  }

  private meter(stream: MediaStream, onLevel: (level: number) => void) {
    const { AudioContext, requestFrame } = this.deps;
    if (!AudioContext || !requestFrame) return;
    try {
      this.audio = new AudioContext();
      const analyser = this.audio.createAnalyser();
      analyser.fftSize = 512;
      this.audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        onLevel(levelOf(samples));
        this.frame = requestFrame(tick);
      };
      tick();
    } catch {
      // The meter is a nicety; recording works without it.
    }
  }

  async stop(): Promise<Blob | null> {
    if (this.frame !== null) this.deps.cancelFrame?.(this.frame);
    this.frame = null;
    const recorder = this.recorder;
    const stream = this.media;
    this.recorder = null;
    this.media = null;
    try {
      void this.audio?.close().catch(() => {});
      this.audio = null;
      if (!recorder || recorder.state === "inactive") return null;
      return await new Promise<Blob | null>((resolve) => {
        recorder.onstop = () =>
          resolve(
            this.chunks.length ? new Blob(this.chunks, { type: recorder.mimeType || this.chunks[0].type }) : null,
          );
        recorder.stop();
      });
    } finally {
      for (const track of stream?.getTracks() ?? []) track.stop();
    }
  }
}

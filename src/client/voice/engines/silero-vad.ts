// Voice activity with the Silero model (S19) through @ricky0123/vad-web, running ONNX in WebAssembly on the
// microphone stream. Loaded on first use, from assets the Worker serves with long cache headers.
import {
  type VoiceActivityDetector,
  type VoiceActivityHandlers,
  type VoiceActivitySession,
  VoiceError,
} from "../ports";

/** Where the model, worklet and ONNX runtime are served; versioned, so they can be cached for a year. */
export const VAD_ASSET_BASE = `/vad/${__VAD_VERSION__}/`;

export class SileroVoiceActivityDetector implements VoiceActivityDetector {
  readonly id = "silero";
  readonly label = "Silero";

  constructor(private readonly base = VAD_ASSET_BASE) {}

  isSupported() {
    return typeof WebAssembly === "object" && typeof globalThis.AudioWorkletNode === "function";
  }

  async start(
    input: { stream: MediaStream | null; silenceMs: number },
    h: VoiceActivityHandlers,
  ): Promise<VoiceActivitySession> {
    const stream = input.stream;
    if (!stream) throw new VoiceError("no-microphone");
    let vad: { destroy(): Promise<void> } | null = null;
    try {
      const { MicVAD } = await import("@ricky0123/vad-web");
      vad = await MicVAD.new({
        model: "v5",
        baseAssetPath: this.base,
        onnxWASMBasePath: this.base,
        // One thread: no cross-origin isolation (SharedArrayBuffer) needed.
        ortConfig: (ort) => {
          ort.env.wasm.numThreads = 1;
        },
        // Listen to the recorder's stream, and never stop its tracks: the recorder owns the microphone.
        getStream: async () => stream,
        pauseStream: async () => {},
        resumeStream: async (s) => s,
        redemptionMs: input.silenceMs,
        minSpeechMs: 250,
        startOnLoad: true,
        onSpeechStart: () => h.onSpeechStart(),
        onSpeechEnd: () => h.onSpeechEnd(),
      });
    } catch {
      throw new VoiceError("failed", "The speech detector couldn't load.");
    }
    const loaded = vad;
    return {
      level() {},
      stop() {
        void loaded.destroy().catch(() => {});
      },
    };
  }
}

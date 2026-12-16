// "Hey Jarvis" on this device with openWakeWord (S21). The microphone stream goes into an AudioWorklet (the tap)
// that resamples it to 16 kHz and posts 80 ms chunks straight to a Web Worker running the three ONNX models.
// Only "wake" comes back to the page; no audio is recorded, stored or sent anywhere.
import { VoiceError, type WakeWordDetector, type WakeWordSession } from "../ports";
import { thresholdFor } from "../wake-pipeline";
import { VAD_ASSET_BASE } from "./silero-vad";
import { WAKE_TAP_NAME, WAKE_TAP_SOURCE } from "./wake-tap";
import type { WakeWorkerIn, WakeWorkerOut } from "./wake-worker-core";

export const WAKE_MODEL_BASE = "/wake/v0.5.1/";

interface WorkerLike {
  onmessage: ((e: MessageEvent<WakeWorkerOut>) => void) | null;
  postMessage(message: WakeWorkerIn, transfer?: Transferable[]): void;
  terminate(): void;
}

export interface WakeDeps {
  AudioContext?: new () => AudioContext;
  AudioWorkletNode?: new (ctx: BaseAudioContext, name: string, opts?: AudioWorkletNodeOptions) => AudioWorkletNode;
  createWorker?: () => WorkerLike;
  createChannel?: () => MessageChannel;
  moduleUrl?: (source: string) => string;
  log?: (message: string) => void;
}

function browserDeps(): WakeDeps {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: new () => AudioContext };
  return {
    AudioContext: g.AudioContext ?? g.webkitAudioContext,
    AudioWorkletNode: g.AudioWorkletNode,
    createWorker:
      typeof g.Worker === "function"
        ? () => new Worker(new URL("./wake-worker.ts", import.meta.url), { type: "module" })
        : undefined,
    createChannel: typeof g.MessageChannel === "function" ? () => new MessageChannel() : undefined,
    moduleUrl: (source) => URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
    log: (message) => console.info(message),
  };
}

export class OpenWakeWordDetector implements WakeWordDetector {
  readonly id = "open-wake-word";
  readonly label = "“Hey Jarvis”";

  constructor(private readonly deps: WakeDeps = browserDeps()) {}

  isSupported() {
    const d = this.deps;
    return Boolean(d.AudioContext && d.AudioWorkletNode && d.createWorker && d.createChannel && d.moduleUrl);
  }

  async start(
    input: { stream: MediaStream | null; sensitivity: number },
    handlers: { onWake(): void; onError?(error: VoiceError): void },
  ): Promise<WakeWordSession> {
    const d = this.deps;
    if (!this.isSupported() || !input.stream) throw new VoiceError("unsupported");
    const Ctx = d.AudioContext as NonNullable<WakeDeps["AudioContext"]>;
    const Node = d.AudioWorkletNode as NonNullable<WakeDeps["AudioWorkletNode"]>;
    const worker = (d.createWorker as NonNullable<WakeDeps["createWorker"]>)();
    const ctx = new Ctx();
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      worker.terminate();
      void ctx.close().catch(() => {});
    };
    try {
      const channel = (d.createChannel as NonNullable<WakeDeps["createChannel"]>)();
      const ready = new Promise<void>((resolve, reject) => {
        worker.onmessage = (e) => {
          const m = e.data;
          if (m.type === "ready") resolve();
          else if (m.type === "error") {
            reject(new VoiceError("failed", m.message));
            if (!stopped) handlers.onError?.(new VoiceError("failed", m.message));
          } else if (m.type === "wake") {
            if (!stopped) handlers.onWake();
          } else if (m.type === "stats") {
            const share = Math.round((m.msPerChunk / 80) * 100);
            d.log?.(`[jarvis] wake word: ${m.msPerChunk.toFixed(1)} ms per 80 ms of audio (${share}% of one core)`);
          }
        };
      });
      worker.postMessage(
        {
          type: "init",
          models: WAKE_MODEL_BASE,
          wasm: VAD_ASSET_BASE,
          threshold: thresholdFor(input.sensitivity),
          port: channel.port2,
        },
        [channel.port2],
      );
      await ctx.audioWorklet.addModule((d.moduleUrl as NonNullable<WakeDeps["moduleUrl"]>)(WAKE_TAP_SOURCE));
      await ready;
      if (stopped) throw new VoiceError("failed");
      const source = ctx.createMediaStreamSource(input.stream);
      const tap = new Node(ctx, WAKE_TAP_NAME, { numberOfInputs: 1, numberOfOutputs: 0 });
      tap.port.postMessage({ port: channel.port1 }, [channel.port1]);
      source.connect(tap);
      await ctx.resume().catch(() => {});
      return {
        stop: () => {
          source.disconnect();
          tap.disconnect();
          stop();
        },
      };
    } catch (error) {
      stop();
      throw error instanceof VoiceError ? error : new VoiceError("failed");
    }
  }
}

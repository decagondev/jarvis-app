// What runs in the wake word's Web Worker (S21): loads the ONNX runtime and the three models, then scores each
// 80 ms chunk the audio tap posts. Only "ready", "wake", "stats" and "error" go back to the page: no audio.
import { WakeWordPipeline } from "../wake-pipeline";
import { loadWakeModels } from "./wake-models";

export type WakeWorkerIn =
  | { type: "init"; models: string; wasm: string; threshold: number; port: MessagePort }
  | { type: "threshold"; threshold: number };

export type WakeWorkerOut =
  { type: "ready" } | { type: "wake" } | { type: "stats"; msPerChunk: number } | { type: "error"; message: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<WakeWorkerIn>) => void) | null;
  postMessage(message: WakeWorkerOut): void;
}

type Ort = typeof import("onnxruntime-web/wasm");
/** Chunks between CPU reports: 10 s of audio. */
export const STATS_EVERY = 125;

export function handleWakeWorker(
  scope: WorkerScope,
  loadOrt: () => Promise<Pick<Ort, "InferenceSession" | "Tensor" | "env">>,
  fetchImpl: (url: string) => Promise<Response> = (url) => fetch(url),
) {
  let pipeline: WakeWordPipeline | null = null;
  let chunks = 0;
  let busyMs = 0;
  scope.onmessage = async (e) => {
    const m = e.data;
    if (m.type === "threshold") return pipeline?.setThreshold(m.threshold);
    try {
      const ort = await loadOrt();
      ort.env.wasm.wasmPaths = m.wasm;
      ort.env.wasm.numThreads = 1;
      const models = await loadWakeModels(ort, async (file) => {
        const res = await fetchImpl(m.models + file);
        if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
        return res.arrayBuffer();
      });
      const p = new WakeWordPipeline(models, m.threshold);
      pipeline = p;
      m.port.onmessage = async (audio: MessageEvent<Float32Array>) => {
        const started = performance.now();
        const result = await p.push(audio.data);
        busyMs += performance.now() - started;
        chunks++;
        if (result.woke) scope.postMessage({ type: "wake" });
        if (chunks >= STATS_EVERY) {
          scope.postMessage({ type: "stats", msPerChunk: busyMs / chunks });
          chunks = 0;
          busyMs = 0;
        }
      };
      scope.postMessage({ type: "ready" });
    } catch (error) {
      scope.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
  };
}

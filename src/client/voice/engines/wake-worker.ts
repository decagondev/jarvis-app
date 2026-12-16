// The wake word's Web Worker entry (S21). See wake-worker-core.ts.
import { handleWakeWorker } from "./wake-worker-core";

handleWakeWorker(self as unknown as Parameters<typeof handleWakeWorker>[0], () => import("onnxruntime-web/wasm"));

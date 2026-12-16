// The three openWakeWord models on the ONNX runtime (S21). Takes the runtime and a loader as arguments, so the
// same code runs in the wake word's Web Worker and in Node checks.
import type * as Ort from "onnxruntime-web";
import { melTransform, type WakeModels } from "../wake-pipeline";

export const WAKE_MODEL_FILES = {
  mel: "melspectrogram.onnx",
  embed: "embedding_model.onnx",
  wake: "hey_jarvis_v0.1.onnx",
} as const;

type Runtime = Pick<typeof Ort, "InferenceSession" | "Tensor">;

export async function loadWakeModels(
  ort: Runtime,
  load: (file: string) => Promise<ArrayBuffer | Uint8Array>,
): Promise<WakeModels> {
  const open = async (file: string) => {
    const bytes = await load(file);
    return ort.InferenceSession.create(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  };
  const [mel, embed, wake] = await Promise.all([
    open(WAKE_MODEL_FILES.mel),
    open(WAKE_MODEL_FILES.embed),
    open(WAKE_MODEL_FILES.wake),
  ]);
  const run = async (session: Ort.InferenceSession, data: Float32Array, dims: number[]) => {
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", data, dims) });
    return out[session.outputNames[0]].data as Float32Array;
  };
  return {
    mel: async (audio) => (await run(mel, audio, [1, audio.length])).map(melTransform),
    embed: async (frames) => (await run(embed, frames, [1, 76, 32, 1])).slice(),
    score: async (features) => (await run(wake, features, [1, 16, 96]))[0],
  };
}

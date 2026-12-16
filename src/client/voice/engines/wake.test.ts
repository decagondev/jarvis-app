import { describe, expect, it, vi } from "vitest";
import { VoiceError } from "../ports";
import { OpenWakeWordDetector, WAKE_MODEL_BASE, type WakeDeps } from "./open-wake-word";
import { Downsampler, WAKE_TAP_NAME, WAKE_TAP_SOURCE } from "./wake-tap";
import { handleWakeWorker, STATS_EVERY, type WakeWorkerIn, type WakeWorkerOut } from "./wake-worker-core";

describe("Downsampler (S21)", () => {
  it("averages 48 kHz down to 16 kHz exactly, across calls", () => {
    const d = new Downsampler(48_000, 16_000);
    expect(Array.from(d.process(new Float32Array([0, 0.3, 0.6, 1, 1])))).toEqual([expect.closeTo(0.3)]);
    expect(Array.from(d.process(new Float32Array([1])))).toEqual([1]);
  });

  it("keeps the right rate for 44.1 kHz and passes 16 kHz through", () => {
    const d = new Downsampler(44_100, 16_000);
    let n = 0;
    for (let i = 0; i < 44_100; i += 128) n += d.process(new Float32Array(Math.min(128, 44_100 - i))).length;
    expect(Math.abs(n - 16_000)).toBeLessThanOrEqual(1);
    const same = new Downsampler(16_000, 16_000).process(new Float32Array([0.1, 0.2]));
    expect(Array.from(same)).toEqual([expect.closeTo(0.1), expect.closeTo(0.2)]);
  });
});

describe("the audio tap worklet (S21)", () => {
  it("runs as an AudioWorklet module and posts 80 ms of 16 kHz audio at a time to the worker's port", () => {
    let Processor:
      | (new () => { port: { onmessage: (e: unknown) => void }; process(i: Float32Array[][]): boolean })
      | null = null;
    let name = "";
    class FakeProcessor {
      port = { onmessage: (_e: unknown) => {} };
    }
    new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", WAKE_TAP_SOURCE)(
      FakeProcessor,
      (n: string, p: typeof Processor) => {
        name = n;
        Processor = p;
      },
      48_000,
    );
    expect(name).toBe(WAKE_TAP_NAME);
    const tap = new (Processor as unknown as new () => InstanceType<NonNullable<typeof Processor>>)();
    const posted: Float32Array[] = [];
    const block = new Float32Array(128).fill(0.25);
    expect(tap.process([[block]])).toBe(true); // nothing posted before the worker's port arrives
    tap.port.onmessage({ data: { port: { postMessage: (b: Float32Array) => posted.push(b) } } });
    for (let i = 0; i < 30; i++) tap.process([[block]]); // 3840 samples at 48 kHz = 1280 at 16 kHz
    expect(posted).toHaveLength(1);
    expect(posted[0]).toHaveLength(1280);
    expect(posted[0][0]).toBeCloseTo(0.25);
  });
});

/** A fake ONNX runtime: each model returns data of its output size; the wake model returns `score`. */
function fakeOrt(score = 0.9) {
  const sizes: Record<string, (n: number) => number> = {
    "melspectrogram.onnx": () => 8 * 32,
    "embedding_model.onnx": () => 96,
    "hey_jarvis_v0.1.onnx": () => 1,
  };
  const env = { wasm: {} as { wasmPaths?: string; numThreads?: number } };
  return {
    env,
    Tensor: class {
      constructor(
        readonly type: string,
        readonly data: Float32Array,
        readonly dims: number[],
      ) {}
    },
    InferenceSession: {
      create: vi.fn(async (bytes: Uint8Array) => {
        const file = new TextDecoder().decode(bytes);
        return {
          inputNames: ["in"],
          outputNames: ["out"],
          run: async () => ({ out: { data: new Float32Array(sizes[file](0)).fill(score) } }),
        };
      }),
    },
  };
}

function workerHarness(opts: { score?: number; missing?: string } = {}) {
  const out: WakeWorkerOut[] = [];
  const scope = {
    onmessage: null as ((e: MessageEvent<WakeWorkerIn>) => void) | null,
    postMessage: (m: WakeWorkerOut) => out.push(m),
  };
  const ort = fakeOrt(opts.score);
  const fetched: string[] = [];
  handleWakeWorker(
    scope,
    async () => ort as never,
    async (url) => {
      fetched.push(url);
      const file = url.split("/").pop() as string;
      return file === opts.missing ? new Response("", { status: 404 }) : new Response(file);
    },
  );
  const port = { onmessage: null as ((e: MessageEvent<Float32Array>) => Promise<void>) | null };
  const init = () =>
    scope.onmessage?.({
      data: { type: "init", models: "/wake/v/", wasm: "/vad/v/", threshold: 0.5, port: port as unknown as MessagePort },
    } as MessageEvent<WakeWorkerIn>);
  const send = async (n: number) => {
    for (let i = 0; i < n; i++) await port.onmessage?.({ data: new Float32Array(1280) } as MessageEvent<Float32Array>);
  };
  return { out, ort, fetched, init, send, scope };
}

describe("the wake word worker (S21)", () => {
  it("loads the runtime single-threaded from the shared path and the three models, then reports ready", async () => {
    const w = workerHarness();
    await w.init();
    expect(w.ort.env.wasm).toEqual({ wasmPaths: "/vad/v/", numThreads: 1 });
    expect(w.fetched.sort()).toEqual(
      ["/wake/v/embedding_model.onnx", "/wake/v/hey_jarvis_v0.1.onnx", "/wake/v/melspectrogram.onnx"].sort(),
    );
    expect(w.out).toEqual([{ type: "ready" }]);
  });

  it("posts wake when the score passes the threshold, CPU stats every 10 s, and never any audio", async () => {
    const w = workerHarness({ score: 0.9 });
    await w.init();
    await w.send(16);
    expect(w.out.filter((m) => m.type === "wake")).toHaveLength(1);
    await w.send(STATS_EVERY - 16);
    expect(w.out.at(-1)).toMatchObject({ type: "stats", msPerChunk: expect.any(Number) });
    for (const m of w.out) expect(Object.keys(m).every((k) => k === "type" || k === "msPerChunk")).toBe(true);
    const quiet = workerHarness({ score: 0.1 });
    await quiet.init();
    await quiet.send(40);
    expect(quiet.out.some((m) => m.type === "wake")).toBe(false);
  });

  it("reports a model that won't load", async () => {
    const w = workerHarness({ missing: "hey_jarvis_v0.1.onnx" });
    await w.init();
    expect(w.out).toEqual([{ type: "error", message: "hey_jarvis_v0.1.onnx: HTTP 404" }]);
  });
});

function adapterHarness(reply: WakeWorkerOut = { type: "ready" }) {
  const worker = {
    onmessage: null as ((e: MessageEvent<WakeWorkerOut>) => void) | null,
    posted: [] as { message: WakeWorkerIn; transfer?: Transferable[] }[],
    postMessage(message: WakeWorkerIn, transfer?: Transferable[]) {
      this.posted.push({ message, transfer });
      queueMicrotask(() => this.onmessage?.({ data: reply } as MessageEvent<WakeWorkerOut>));
    },
    terminate: vi.fn(),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const ctx = {
    audioWorklet: { addModule: vi.fn(async () => {}) },
    createMediaStreamSource: vi.fn(() => source),
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  const tapPosted: unknown[] = [];
  const tap = { port: { postMessage: (m: unknown) => tapPosted.push(m) }, disconnect: vi.fn() };
  const channel = { port1: { id: 1 }, port2: { id: 2 } };
  const log = vi.fn();
  const nodeArgs: unknown[][] = [];
  const deps: WakeDeps = {
    AudioContext: class {
      constructor() {
        // biome-ignore lint/correctness/noConstructorReturn: the fake hands back the shared test double
        return ctx;
      }
    } as unknown as WakeDeps["AudioContext"],
    AudioWorkletNode: class {
      constructor(...args: unknown[]) {
        nodeArgs.push(args);
        // biome-ignore lint/correctness/noConstructorReturn: the fake hands back the shared test double
        return tap;
      }
    } as unknown as WakeDeps["AudioWorkletNode"],
    createWorker: () => worker,
    createChannel: () => channel as unknown as MessageChannel,
    moduleUrl: (s) => `blob:${s.length}`,
    log,
  };
  return { deps, worker, source, ctx, tap, tapPosted, channel, log, nodeArgs, stream: {} as MediaStream };
}

describe("OpenWakeWordDetector (S21)", () => {
  it("wires the microphone to the tap and the tap to the worker, with the sensitivity as a threshold", async () => {
    const h = adapterHarness();
    const onWake = vi.fn();
    const session = await new OpenWakeWordDetector(h.deps).start({ stream: h.stream, sensitivity: 0.7 }, { onWake });
    const init = h.worker.posted[0];
    expect(init.message).toMatchObject({ type: "init", models: WAKE_MODEL_BASE, threshold: expect.closeTo(0.3) });
    expect(init.transfer).toEqual([h.channel.port2]);
    expect(h.ctx.audioWorklet.addModule).toHaveBeenCalledWith(`blob:${WAKE_TAP_SOURCE.length}`);
    expect(h.nodeArgs).toEqual([[h.ctx, WAKE_TAP_NAME, { numberOfInputs: 1, numberOfOutputs: 0 }]]);
    expect(h.tapPosted).toEqual([{ port: h.channel.port1 }]);
    expect(h.source.connect).toHaveBeenCalledWith(h.tap);

    h.worker.onmessage?.({ data: { type: "wake" } } as MessageEvent<WakeWorkerOut>);
    expect(onWake).toHaveBeenCalledTimes(1);
    h.worker.onmessage?.({ data: { type: "stats", msPerChunk: 3.2 } } as MessageEvent<WakeWorkerOut>);
    expect(h.log).toHaveBeenCalledWith("[jarvis] wake word: 3.2 ms per 80 ms of audio (4% of one core)");

    session.stop();
    expect(h.worker.terminate).toHaveBeenCalled();
    expect(h.ctx.close).toHaveBeenCalled();
    expect(h.source.disconnect).toHaveBeenCalled();
    h.worker.onmessage?.({ data: { type: "wake" } } as MessageEvent<WakeWorkerOut>);
    expect(onWake).toHaveBeenCalledTimes(1); // nothing after stop
  });

  it("rejects and cleans up when the worker can't load, and without a stream or support", async () => {
    const h = adapterHarness({ type: "error", message: "no model" });
    await expect(
      new OpenWakeWordDetector(h.deps).start({ stream: h.stream, sensitivity: 0.5 }, { onWake: () => {} }),
    ).rejects.toMatchObject({ code: "failed" });
    expect(h.worker.terminate).toHaveBeenCalled();
    expect(h.ctx.close).toHaveBeenCalled();
    await expect(
      new OpenWakeWordDetector(adapterHarness().deps).start({ stream: null, sensitivity: 0.5 }, { onWake: () => {} }),
    ).rejects.toBeInstanceOf(VoiceError);
    expect(new OpenWakeWordDetector({}).isSupported()).toBe(false);
  });
});

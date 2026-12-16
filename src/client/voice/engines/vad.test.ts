import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceError } from "../ports";
import { EnergyVoiceActivityDetector } from "./energy-vad";

const vadMock = vi.hoisted(() => ({ options: null as Record<string, unknown> | null, fail: false, destroy: vi.fn() }));
vi.mock("@ricky0123/vad-web", () => ({
  MicVAD: {
    new: vi.fn(async (options: Record<string, unknown>) => {
      if (vadMock.fail) throw new Error("wasm blocked");
      vadMock.options = options;
      return { destroy: vadMock.destroy };
    }),
  },
}));

const { SileroVoiceActivityDetector } = await import("./silero-vad");

afterEach(() => {
  vadMock.options = null;
  vadMock.fail = false;
  vadMock.destroy.mockReset();
  vadMock.destroy.mockResolvedValue(undefined);
});

describe("EnergyVoiceActivityDetector (S19)", () => {
  it("turns microphone levels into speech start and end", async () => {
    const h = { onSpeechStart: vi.fn(), onSpeechEnd: vi.fn() };
    const s = await new EnergyVoiceActivityDetector().start({ silenceMs: 300 }, h);
    for (let t = 0; t <= 600; t += 20) s.level(0.6, t);
    expect(h.onSpeechStart).toHaveBeenCalledOnce();
    for (let t = 620; t <= 1000; t += 20) s.level(0.01, t);
    expect(h.onSpeechEnd).toHaveBeenCalledOnce();
    s.stop();
    for (let t = 1020; t <= 2000; t += 20) s.level(0.6, t);
    expect(h.onSpeechStart).toHaveBeenCalledOnce();
  });
});

describe("SileroVoiceActivityDetector (S19)", () => {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;

  it("runs Silero on the recorder's stream with one ONNX thread, assets from the versioned path", async () => {
    const h = { onSpeechStart: vi.fn(), onSpeechEnd: vi.fn() };
    const session = await new SileroVoiceActivityDetector("/vad/1.2.3/").start({ stream, silenceMs: 1200 }, h);
    const o = vadMock.options as Record<string, (...a: unknown[]) => unknown> & Record<string, unknown>;
    expect(o.baseAssetPath).toBe("/vad/1.2.3/");
    expect(o.onnxWASMBasePath).toBe("/vad/1.2.3/");
    expect(o.model).toBe("v5");
    expect(o.redemptionMs).toBe(1200);
    const ort = { env: { wasm: { numThreads: 4 } } };
    o.ortConfig(ort);
    expect(ort.env.wasm.numThreads).toBe(1);
    expect(await o.getStream()).toBe(stream);
    // Pausing must never stop the recorder's microphone tracks.
    await o.pauseStream(stream);
    expect(track.stop).not.toHaveBeenCalled();
    o.onSpeechStart();
    o.onSpeechEnd(new Float32Array());
    expect(h.onSpeechStart).toHaveBeenCalledOnce();
    expect(h.onSpeechEnd).toHaveBeenCalledOnce();
    session.stop();
    expect(vadMock.destroy).toHaveBeenCalled();
  });

  it("rejects with a voice error when the model can't load, or without a stream", async () => {
    vadMock.fail = true;
    const h = { onSpeechStart: vi.fn(), onSpeechEnd: vi.fn() };
    await expect(new SileroVoiceActivityDetector().start({ stream, silenceMs: 900 }, h)).rejects.toBeInstanceOf(
      VoiceError,
    );
    await expect(new SileroVoiceActivityDetector().start({ stream: null, silenceMs: 900 }, h)).rejects.toMatchObject({
      code: "no-microphone",
    });
  });
});

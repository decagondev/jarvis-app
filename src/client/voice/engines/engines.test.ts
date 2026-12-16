import { describe, expect, it, vi } from "vitest";
import { pickSpeechToText, type SpeechToTextHandlers, type VoiceEngines, VoiceError } from "../ports";
import { BrowserSpeechToText, browserRecognition, type RecognitionLike } from "./browser-stt";
import { levelOf, type MediaDeps, MediaRecorderAudioRecorder, toVoiceError } from "./media-recorder";

/** A scriptable stand-in for SpeechRecognition. */
class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition;
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn(() => {
    this.onerror?.({ error: "aborted" });
    this.onend?.();
  });
  constructor() {
    FakeRecognition.last = this;
  }
  emit(resultIndex: number, results: [string, boolean][]) {
    this.onresult?.({
      resultIndex,
      results: results.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
    });
  }
}

const handlers = () =>
  ({ onInterim: vi.fn(), onFinal: vi.fn(), onError: vi.fn(), onEnd: vi.fn() }) satisfies SpeechToTextHandlers;

describe("BrowserSpeechToText (S13)", () => {
  it("finds the standard or prefixed constructor, and is unsupported without one", () => {
    expect(browserRecognition({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    expect(browserRecognition({})).toBeUndefined();
    expect(new BrowserSpeechToText(undefined).isSupported()).toBe(false);
    expect(() => new BrowserSpeechToText(undefined).start({}, handlers())).toThrow(VoiceError);
  });

  it("listens continuously with interim results in the requested language", () => {
    new BrowserSpeechToText(FakeRecognition).start({ language: "en-GB" }, handlers());
    const r = FakeRecognition.last;
    expect([r.continuous, r.interimResults, r.lang]).toEqual([true, true, "en-GB"]);
    expect(r.start).toHaveBeenCalledOnce();
  });

  it("reports final pieces in order and the rest as one interim guess", () => {
    const h = handlers();
    new BrowserSpeechToText(FakeRecognition).start({}, h);
    FakeRecognition.last.emit(0, [
      ["What's the", true],
      [" weather", false],
      [" in", false],
    ]);
    FakeRecognition.last.emit(1, [
      ["What's the", true],
      [" weather in Leeds", true],
    ]);
    expect(h.onFinal.mock.calls).toEqual([["What's the"], [" weather in Leeds"]]);
    expect(h.onInterim.mock.calls).toEqual([[" weather in"]]);
  });

  it("maps recogniser errors to voice errors and ends once", () => {
    const h = handlers();
    new BrowserSpeechToText(FakeRecognition).start({}, h);
    FakeRecognition.last.onerror?.({ error: "not-allowed" });
    FakeRecognition.last.onend?.();
    FakeRecognition.last.onend?.();
    expect(h.onError.mock.calls[0][0].code).toBe("not-allowed");
    expect(h.onEnd).toHaveBeenCalledOnce();
    for (const [raw, code] of [
      ["audio-capture", "no-microphone"],
      ["no-speech", "no-speech"],
      ["network", "network"],
      ["bad-grammar", "failed"],
    ]) {
      const h2 = handlers();
      new BrowserSpeechToText(FakeRecognition).start({}, h2);
      FakeRecognition.last.onerror?.({ error: raw });
      expect(h2.onError.mock.calls[0][0].code).toBe(code);
    }
  });

  it("stop delivers and ends; abort ends without reporting an error", () => {
    const h = handlers();
    new BrowserSpeechToText(FakeRecognition).start({}, h).stop();
    expect(FakeRecognition.last.stop).toHaveBeenCalledOnce();
    expect(h.onEnd).toHaveBeenCalledOnce();
    const h2 = handlers();
    new BrowserSpeechToText(FakeRecognition).start({}, h2).abort();
    expect(h2.onError).not.toHaveBeenCalled();
    expect(h2.onEnd).toHaveBeenCalledOnce();
  });

  it("a recogniser that refuses to start reports a failure and ends", () => {
    class Broken extends FakeRecognition {
      start = vi.fn(() => {
        throw new Error("InvalidStateError");
      });
    }
    const h = handlers();
    new BrowserSpeechToText(Broken).start({}, h);
    expect(h.onError.mock.calls[0][0].code).toBe("failed");
    expect(h.onEnd).toHaveBeenCalledOnce();
  });
});

/** A media stack of fakes; `tracks` records whether the microphone was released. */
function fakeMedia(opts: { deny?: string } = {}) {
  const tracks = [{ stop: vi.fn() }];
  const stream = { getTracks: () => tracks } as unknown as MediaStream;
  class FakeMediaRecorder {
    static last: FakeMediaRecorder;
    state: RecordingState = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor(readonly stream: MediaStream) {
      FakeMediaRecorder.last = this;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio-bytes"], { type: "audio/webm" }) });
      this.onstop?.();
    }
  }
  const analyser = { fftSize: 0, getByteTimeDomainData: (a: Uint8Array) => a.fill(255) };
  const close = vi.fn(async () => {});
  class FakeAudioContext {
    createAnalyser = () => analyser;
    createMediaStreamSource = () => ({ connect: vi.fn() });
    close = close;
  }
  const deps: MediaDeps = {
    getUserMedia: vi.fn(async () => {
      if (opts.deny) throw Object.assign(new Error("denied"), { name: opts.deny });
      return stream;
    }),
    MediaRecorder: FakeMediaRecorder as unknown as MediaDeps["MediaRecorder"],
    AudioContext: FakeAudioContext as unknown as MediaDeps["AudioContext"],
    requestFrame: vi.fn(() => 1),
    cancelFrame: vi.fn(),
  };
  return { deps, tracks, close };
}

describe("MediaRecorderAudioRecorder (S13)", () => {
  it("records, reports a level, and returns the audio on stop", async () => {
    const { deps } = fakeMedia();
    const rec = new MediaRecorderAudioRecorder(deps);
    const onLevel = vi.fn();
    await rec.start({ onLevel });
    expect(onLevel).toHaveBeenCalledWith(1);
    const blob = await rec.stop();
    expect(blob?.type).toBe("audio/webm");
    expect(await blob?.text()).toBe("audio-bytes");
  });

  it("releases the microphone and stops metering on stop (privacy)", async () => {
    const { deps, tracks, close } = fakeMedia();
    const rec = new MediaRecorderAudioRecorder(deps);
    await rec.start({ onLevel: () => {} });
    await rec.stop();
    expect(tracks[0].stop).toHaveBeenCalledOnce();
    expect(deps.cancelFrame).toHaveBeenCalledWith(1);
    expect(close).toHaveBeenCalledOnce();
  });

  it("maps a refused or missing microphone to voice errors", async () => {
    await expect(
      new MediaRecorderAudioRecorder(fakeMedia({ deny: "NotAllowedError" }).deps).start(),
    ).rejects.toMatchObject({
      code: "not-allowed",
    });
    await expect(
      new MediaRecorderAudioRecorder(fakeMedia({ deny: "NotFoundError" }).deps).start(),
    ).rejects.toMatchObject({
      code: "no-microphone",
    });
    expect(toVoiceError(new TypeError("x")).code).toBe("failed");
  });

  it("is unsupported without getUserMedia, and stop before start returns nothing", async () => {
    const rec = new MediaRecorderAudioRecorder({});
    expect(rec.isSupported()).toBe(false);
    await expect(rec.start()).rejects.toMatchObject({ code: "unsupported" });
    expect(await rec.stop()).toBeNull();
  });

  it("levelOf is silent for a flat signal and full for a loud one", () => {
    expect(levelOf(new Uint8Array(64).fill(128))).toBe(0);
    expect(levelOf(new Uint8Array(64).fill(255))).toBe(1);
    expect(levelOf(new Uint8Array(0))).toBe(0);
  });
});

describe("pickSpeechToText (S13)", () => {
  const recorder = (supported: boolean) => ({ isSupported: () => supported, start: vi.fn(), stop: vi.fn() });
  const engine = (id: string, supported: boolean) => ({ id, label: id, isSupported: () => supported, start: vi.fn() });

  it("picks the first supported engine", () => {
    const engines: VoiceEngines = { recorder: recorder(true), speechToText: [engine("a", false), engine("b", true)] };
    expect(pickSpeechToText(engines).engine?.id).toBe("b");
  });

  it("explains why voice input is unavailable", () => {
    expect(pickSpeechToText({ recorder: recorder(true), speechToText: [engine("a", false)] }).reason).toMatch(
      /no built-in speech recognition/,
    );
    expect(pickSpeechToText({ recorder: recorder(false), speechToText: [engine("a", true)] }).reason).toMatch(
      /microphone/,
    );
  });
});

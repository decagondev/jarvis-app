import { describe, expect, it, vi } from "vitest";
import { pickSpeechToText, type SpeechToTextHandlers, type VoiceEngines, VoiceError } from "../ports";
import { BrowserSpeechToText, browserRecognition, type RecognitionLike } from "./browser-stt";
import { levelOf, type MediaDeps, MediaRecorderAudioRecorder, toVoiceError } from "./media-recorder";
import { ServerSpeechToText } from "./server-stt";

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

  it("restart drops what was recorded and records afresh without closing the microphone (S20)", async () => {
    const { deps, tracks } = fakeMedia();
    const rec = new MediaRecorderAudioRecorder(deps);
    await rec.start();
    const first = (deps.MediaRecorder as unknown as { last: { state: string } }).last;
    rec.restart();
    const second = (deps.MediaRecorder as unknown as { last: { state: string } }).last;
    expect(first.state).toBe("inactive");
    expect(second).not.toBe(first);
    expect(second.state).toBe("recording");
    expect(tracks[0].stop).not.toHaveBeenCalled();
    expect(deps.getUserMedia).toHaveBeenCalledOnce();
    // Only the new recording comes back: the first one's audio was dropped.
    expect(await (await rec.stop())?.text()).toBe("audio-bytes");
    rec.restart(); // after stop: nothing to restart
    expect((deps.MediaRecorder as unknown as { last: unknown }).last).toBe(second);
  });

  it("with record: false the microphone opens without recording until restart (S21: nothing kept before the wake word)", async () => {
    const { deps } = fakeMedia();
    const created = vi.fn();
    const Base = deps.MediaRecorder as unknown as new (s: MediaStream) => MediaRecorder;
    deps.MediaRecorder = class extends (Base as new (s: MediaStream) => object) {
      constructor(s: MediaStream) {
        super(s);
        created();
      }
    } as unknown as MediaDeps["MediaRecorder"];
    const rec = new MediaRecorderAudioRecorder(deps);
    await rec.start({ record: false });
    expect(rec.stream()).not.toBeNull();
    expect(created).not.toHaveBeenCalled();
    rec.restart();
    expect(created).toHaveBeenCalledOnce();
    expect(await (await rec.stop())?.text()).toBe("audio-bytes");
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
    const engines: VoiceEngines = {
      recorder: recorder(true),
      speechToText: [engine("a", false), engine("b", true)],
      textToSpeech: [],
    };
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

describe("ServerSpeechToText (S14)", () => {
  const recorderWith = (blob: Blob | null) => ({
    isSupported: () => true,
    start: vi.fn(),
    stop: vi.fn(async () => blob),
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("on stop, posts the recording and reports the transcript, then ends", async () => {
    const blob = new Blob(["audio"], { type: "audio/webm;codecs=opus" });
    const post = vi.fn(async (_audio: Blob, _signal: AbortSignal) => Response.json({ text: "Hello from the server" }));
    const h = handlers();
    new ServerSpeechToText(recorderWith(blob), post, () => true).start({}, h).stop();
    await flush();
    expect(post.mock.calls[0][0]).toBe(blob);
    expect(h.onFinal).toHaveBeenCalledWith("Hello from the server");
    expect(h.onEnd).toHaveBeenCalledOnce();
  });

  it("shows the server's message when it cannot transcribe, and a general one for outages", async () => {
    const blob = new Blob(["audio"]);
    const h = handlers();
    const post = vi.fn(async () => Response.json({ message: "Choose your OpenAI connection" }, { status: 400 }));
    new ServerSpeechToText(recorderWith(blob), post, () => true).start({}, h).stop();
    await flush();
    expect(h.onError.mock.calls[0][0].message).toBe("Choose your OpenAI connection");
    const h2 = handlers();
    const down = vi.fn(async () => Response.json({ error: "vault_not_configured" }, { status: 503 }));
    new ServerSpeechToText(recorderWith(blob), down, () => true).start({}, h2).stop();
    await flush();
    expect(h2.onError.mock.calls[0][0].message).toMatch(/isn't available right now/);
    expect(h2.onEnd).toHaveBeenCalledOnce();
  });

  it("reports a network failure, and sends nothing for an empty recording", async () => {
    const h = handlers();
    const failing = vi.fn(async () => {
      throw new TypeError("offline");
    });
    new ServerSpeechToText(recorderWith(new Blob(["a"])), failing, () => true).start({}, h).stop();
    await flush();
    expect(h.onError.mock.calls[0][0].code).toBe("network");
    const h2 = handlers();
    const post = vi.fn();
    new ServerSpeechToText(recorderWith(null), post, () => true).start({}, h2).stop();
    await flush();
    expect(post).not.toHaveBeenCalled();
    expect(h2.onFinal).not.toHaveBeenCalled();
    expect(h2.onEnd).toHaveBeenCalledOnce();
  });

  it("abort discards the recording without posting or reporting an error", async () => {
    const recorder = recorderWith(new Blob(["a"]));
    const post = vi.fn();
    const h = handlers();
    new ServerSpeechToText(recorder, post, () => true).start({}, h).abort();
    await flush();
    expect(recorder.stop).toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(h.onError).not.toHaveBeenCalled();
    expect(h.onEnd).toHaveBeenCalledOnce();
  });

  it("is supported only where the browser can record", () => {
    expect(new ServerSpeechToText(recorderWith(null), vi.fn(), () => false).isSupported()).toBe(false);
    expect(
      new ServerSpeechToText({ ...recorderWith(null), isSupported: () => false }, vi.fn(), () => true).isSupported(),
    ).toBe(false);
  });

  it("pickSpeechToText honours the preference, falling back to what the browser supports", () => {
    const recorder = recorderWith(null);
    const browser = { id: "browser", label: "b", isSupported: () => false, start: vi.fn() };
    const server = { id: "server", label: "s", isSupported: () => true, start: vi.fn() };
    expect(pickSpeechToText({ recorder, speechToText: [browser, server] }, "browser").engine?.id).toBe("server");
    const both = { recorder, speechToText: [{ ...browser, isSupported: () => true }, server] };
    expect(pickSpeechToText(both, "server").engine?.id).toBe("server");
    expect(pickSpeechToText(both, "browser").engine?.id).toBe("browser");
  });
});

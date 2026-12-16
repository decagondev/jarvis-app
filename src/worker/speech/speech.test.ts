import { describe, expect, it } from "vitest";
import { PROVIDER_PRESETS } from "../../shared/providers/presets";
import { STT_ENGINES, sttAudioType, whisperLanguage } from "../../shared/speech/stt-engines";
import { createOpenAICompatibleSpeechToText, isoLanguage } from "../adapters/openai-compatible/stt";
import { type AiLike, createWorkersAiSpeechToText, toBase64 } from "../adapters/workers-ai/stt";
import { fakeServer } from "../test-utils/contracts/connection-tester.contract";
import { OPENAI_JSON, WHISPER_VERBOSE, WORKERS_AI_WHISPER } from "../test-utils/contracts/fixtures/stt";
import {
  type SttFailure,
  type SttHarness,
  speechToTextContract,
} from "../test-utils/contracts/speech-to-text.contract";
import { createSpeechEngineRegistry } from "./registry";

const KEY = "sk-secret-stt-0123456789";
const STATUS: Record<SttFailure, number> = { auth: 401, rate_limit: 429, upstream: 503, network: 0 };

/** The OpenAI audio API over a fake server: checks the key and reads the multipart form. */
function httpHarness(baseUrl: string, model: string): SttHarness {
  let next: (signal?: AbortSignal | null) => Response | Promise<Response> = () => Response.json({});
  let last: { audioBytes: number; language: string | undefined } | undefined;
  let signal: AbortSignal | null | undefined;
  const server = fakeServer(() => next(signal));
  const fetch: typeof server.fetch = async (input, init) => {
    const form = init?.body as FormData;
    const file = form.get("file") as File;
    last = { audioBytes: file.size, language: (form.get("language") as string | null) ?? undefined };
    expect(new URL(input).pathname.endsWith("/audio/transcriptions")).toBe(true);
    expect(form.get("model")).toBe(model);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(init?.redirect).toBe("manual");
    signal = init?.signal;
    return server.fetch(input, init);
  };
  return {
    make: () => createOpenAICompatibleSpeechToText({ baseUrl, apiKey: KEY, model, fetch }),
    succeed: (body) => {
      next = () => Response.json(body);
    },
    fail: (kind) => {
      next =
        kind === "network"
          ? () => Promise.reject(new TypeError("fetch failed"))
          : () => new Response(`internal detail ${KEY}`, { status: STATUS[kind] });
    },
    hang: () => {
      // Like fetch: pending until the request's signal aborts.
      next = (s) =>
        new Promise((_, reject) =>
          s?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
        );
    },
    lastCall: () => last,
  };
}

/** The Workers AI binding as a fake. */
function aiHarness(): SttHarness {
  let next: () => Promise<unknown> = async () => ({});
  let last: { audioBytes: number; language: string | undefined } | undefined;
  const ai: AiLike = {
    run: (model, input) => {
      expect(model).toBe("@cf/openai/whisper-large-v3-turbo");
      last = { audioBytes: atob(String(input.audio)).length, language: input.language as string | undefined };
      return next();
    },
  };
  return {
    make: () => createWorkersAiSpeechToText({ ai, model: "@cf/openai/whisper-large-v3-turbo" }),
    succeed: (body) => {
      next = async () => body;
    },
    fail: () => {
      next = async () => {
        throw new Error("internal detail: 3010 model error");
      };
    },
    hang: () => {
      next = () => new Promise(() => {});
    },
    lastCall: () => last,
  };
}

const EXPECTED_FULL = { text: "Hello Jarvis, what's the time?", language: "en", durationSec: 2.36 };

describe("SpeechToText contract: OpenAI gpt-4o-mini-transcribe (S14)", () => {
  speechToTextContract({
    harness: () => httpHarness(PROVIDER_PRESETS.openai.defaultBaseUrl, "gpt-4o-mini-transcribe"),
    fixture: OPENAI_JSON,
    expected: { text: "Hello Jarvis, what's the time?", language: undefined, durationSec: undefined },
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("SpeechToText contract: OpenAI whisper-1 (S14)", () => {
  speechToTextContract({
    harness: () => httpHarness(PROVIDER_PRESETS.openai.defaultBaseUrl, "whisper-1"),
    fixture: WHISPER_VERBOSE,
    expected: EXPECTED_FULL,
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("SpeechToText contract: Groq whisper-large-v3-turbo (S14)", () => {
  speechToTextContract({
    harness: () => httpHarness(PROVIDER_PRESETS.groq.defaultBaseUrl, "whisper-large-v3-turbo"),
    fixture: WHISPER_VERBOSE,
    expected: EXPECTED_FULL,
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("SpeechToText contract: Workers AI Whisper (S14)", () => {
  speechToTextContract({
    harness: aiHarness,
    fixture: WORKERS_AI_WHISPER,
    expected: EXPECTED_FULL,
    failures: ["upstream"],
  });
});

describe("speech engines (S14)", () => {
  it("asks Whisper models for verbose output and newer models for plain json", async () => {
    const formats: unknown[] = [];
    const fetch = async (_url: string, init?: RequestInit) => {
      formats.push((init!.body as FormData).get("response_format"));
      return Response.json(OPENAI_JSON);
    };
    for (const model of ["whisper-1", "gpt-4o-mini-transcribe"]) {
      await createOpenAICompatibleSpeechToText({ baseUrl: "https://x.test/v1", apiKey: KEY, model, fetch }).transcribe(
        new ArrayBuffer(8),
        { mimeType: "audio/webm" },
        new AbortController().signal,
      );
    }
    expect(formats).toEqual(["verbose_json", "json"]);
  });

  it("names the uploaded file with the audio's extension", async () => {
    let name = "";
    const fetch = async (_url: string, init?: RequestInit) => {
      name = ((init!.body as FormData).get("file") as File).name;
      return Response.json(OPENAI_JSON);
    };
    const stt = createOpenAICompatibleSpeechToText({
      baseUrl: "https://x.test/v1",
      apiKey: KEY,
      model: "whisper-1",
      fetch,
    });
    await stt.transcribe(new ArrayBuffer(8), { mimeType: "audio/mp4" }, new AbortController().signal);
    expect(name).toBe("speech.mp4");
  });

  it("Workers AI without the binding explains it is not set up", async () => {
    const error = await createWorkersAiSpeechToText({ ai: undefined, model: "m" })
      .transcribe(new ArrayBuffer(8), { mimeType: "audio/webm" }, new AbortController().signal)
      .catch((e) => e);
    expect(error.message).toMatch(/not set up/);
  });

  it("base64-encodes long recordings without overflowing the stack", () => {
    const big = new Uint8Array(3_000_000).fill(65);
    expect(toBase64(big.buffer).length).toBe(4_000_000);
  });

  it("normalises languages and audio types", () => {
    expect([isoLanguage("english"), isoLanguage("EN"), isoLanguage("klingon"), isoLanguage(7)]).toEqual([
      "en",
      "en",
      undefined,
      undefined,
    ]);
    expect([whisperLanguage("en-GB"), whisperLanguage(null)]).toEqual(["en", undefined]);
    expect([sttAudioType("audio/webm;codecs=opus"), sttAudioType("video/mp4"), sttAudioType(null)]).toEqual([
      "audio/webm",
      null,
      null,
    ]);
  });

  it("registers every server engine, with providers that declare speech-to-text", () => {
    const registry = createSpeechEngineRegistry();
    const server = Object.values(STT_ENGINES).filter((e) => e.runs === "server");
    expect(
      registry
        .listStt()
        .map((e) => e.id)
        .sort(),
    ).toEqual(server.map((e) => e.id).sort());
    for (const e of server) {
      if (e.provider) expect(PROVIDER_PRESETS[e.provider].capabilities).toContain("stt");
    }
  });
});

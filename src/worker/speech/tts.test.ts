import { describe, expect, it } from "vitest";
import { PROVIDER_PRESETS } from "../../shared/providers/presets";
import { TTS_ENGINES } from "../../shared/speech/tts-engines";
import { createElevenLabsTextToSpeech, createElevenLabsVoices } from "../adapters/elevenlabs/tts";
import { createGroqTextToSpeech } from "../adapters/groq/tts";
import { createOpenAITextToSpeech } from "../adapters/openai-compatible/tts";
import type { AiLike } from "../adapters/workers-ai/stt";
import { createWorkersAiTextToSpeech } from "../adapters/workers-ai/tts";
import type { SttFailure } from "../test-utils/contracts/speech-to-text.contract";
import { type TtsCall, type TtsHarness, textToSpeechContract } from "../test-utils/contracts/text-to-speech.contract";
import { wav } from "../test-utils/wav";
import { createSpeechEngineRegistry } from "./registry";

const KEY = "sk-tts-secret-0123456789";
const VOICE_ID = "21m00Tcm4TlvDq8ikWAM";
const STATUS: Record<SttFailure, number> = { auth: 401, rate_limit: 429, upstream: 500, network: 0 };

/** An HTTP provider: `read` turns a request into the call the contract checks; `authed` checks the key. */
function httpHarness(opts: {
  make: (fetch: (url: string, init?: RequestInit) => Promise<Response>) => ReturnType<TtsHarness["make"]>;
  read: (url: URL, body: Record<string, unknown>) => TtsCall;
  authed: (headers: Headers) => boolean;
}): TtsHarness {
  let next: (signal?: AbortSignal | null) => Promise<Response> = async () => new Response(null, { status: 500 });
  let last: TtsCall | undefined;
  const fetch = async (url: string, init?: RequestInit) => {
    expect(opts.authed(new Headers(init?.headers))).toBe(true);
    expect(init?.redirect).toBe("manual");
    last = opts.read(new URL(url), JSON.parse(String(init?.body)));
    return next(init?.signal);
  };
  return {
    make: () => opts.make(fetch),
    succeed: (audio) => {
      next = async () => new Response(audio as Uint8Array<ArrayBuffer>, { headers: { "content-type": "audio/mpeg" } });
    },
    fail: (kind) => {
      next =
        kind === "network"
          ? () => Promise.reject(new TypeError("fetch failed"))
          : async () => new Response(`detail ${KEY}`, { status: STATUS[kind] });
    },
    hang: () => {
      next = (s) =>
        new Promise((_, reject) =>
          s?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
        );
    },
    lastCall: () => last,
  };
}

describe("TextToSpeech contract: OpenAI (S16)", () => {
  textToSpeechContract({
    harness: () =>
      httpHarness({
        make: (fetch) =>
          createOpenAITextToSpeech({ baseUrl: PROVIDER_PRESETS.openai.defaultBaseUrl, apiKey: KEY, fetch }),
        read: (url, b) => {
          expect(url.pathname).toBe("/v1/audio/speech");
          expect(b.response_format).toBe("mp3");
          return { text: String(b.input), voice: String(b.voice), model: String(b.model), speed: b.speed as number };
        },
        authed: (h) => h.get("authorization") === `Bearer ${KEY}`,
      }),
    voice: "nova",
    model: "gpt-4o-mini-tts",
    clampedFast: 2,
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("TextToSpeech contract: ElevenLabs (S16)", () => {
  textToSpeechContract({
    harness: () =>
      httpHarness({
        make: (fetch) =>
          createElevenLabsTextToSpeech({ baseUrl: PROVIDER_PRESETS.elevenlabs.defaultBaseUrl, apiKey: KEY, fetch }),
        read: (url, b) => {
          const voice = url.pathname.match(/^\/v1\/text-to-speech\/([^/]+)\/stream$/)?.[1] ?? "";
          expect(url.searchParams.get("output_format")).toBe("mp3_44100_128");
          const settings = b.voice_settings as { speed: number };
          return { text: String(b.text), voice, model: String(b.model_id), speed: settings.speed };
        },
        authed: (h) => h.get("xi-api-key") === KEY && !h.has("authorization"),
      }),
    voice: VOICE_ID,
    model: "eleven_flash_v2_5",
    clampedFast: 1.2,
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("TextToSpeech contract: Groq Orpheus (S43)", () => {
  textToSpeechContract({
    harness: () =>
      httpHarness({
        make: (fetch) => createGroqTextToSpeech({ baseUrl: PROVIDER_PRESETS.groq.defaultBaseUrl, apiKey: KEY, fetch }),
        read: (url, b) => {
          expect(url.pathname).toBe("/openai/v1/audio/speech");
          expect(b.response_format).toBe("wav");
          expect(b).not.toHaveProperty("speed");
          return { text: String(b.input), voice: String(b.voice), model: String(b.model) };
        },
        authed: (h) => h.get("authorization") === `Bearer ${KEY}`,
      }),
    voice: "troy",
    model: "canopylabs/orpheus-v1-english",
    clampedFast: undefined,
    failures: ["auth", "rate_limit", "upstream", "network"],
    secret: KEY,
  });
});

describe("Groq voices (S43)", () => {
  const long = Array.from(
    { length: 16 },
    (_, i) => `This is sentence number ${i + 1} of a longer spoken reply here.`,
  ).join(" ");

  it("speaks text past Groq's 200-character limit in pieces, in order, joined into one WAV", async () => {
    const sent: string[] = [];
    let open = 0;
    let most = 0;
    const tts = createGroqTextToSpeech({
      baseUrl: PROVIDER_PRESETS.groq.defaultBaseUrl,
      apiKey: KEY,
      fetch: async (_url, init) => {
        const { input } = JSON.parse(String(init?.body));
        const n = sent.push(input);
        open++;
        most = Math.max(most, open);
        await new Promise((r) => setTimeout(r, (7 - n) * 2));
        open--;
        return new Response(wav([n, n]) as Uint8Array<ArrayBuffer>, { headers: { "content-type": "audio/wav" } });
      },
    });
    const out = await tts.synthesize(
      long,
      { model: "canopylabs/orpheus-v1-english", voice: "troy" },
      new AbortController().signal,
    );
    expect(out.contentType).toBe("audio/wav");
    expect(sent.length).toBeGreaterThan(1);
    for (const piece of sent) expect(piece.length).toBeLessThanOrEqual(200);
    expect(sent.join(" ")).toBe(long);
    expect(most).toBeLessThanOrEqual(3);
    const bytes = new Uint8Array(await new Response(out.stream).arrayBuffer());
    expect([...bytes.subarray(44)]).toEqual(sent.flatMap((_, i) => [i + 1, i + 1]));
  });

  it("fails the whole text when one piece fails, keeping the provider's error kind", async () => {
    let n = 0;
    const tts = createGroqTextToSpeech({
      baseUrl: PROVIDER_PRESETS.groq.defaultBaseUrl,
      apiKey: KEY,
      fetch: async () =>
        ++n === 2
          ? new Response(`limit ${KEY}`, { status: 429 })
          : new Response(wav([1]) as Uint8Array<ArrayBuffer>, { headers: { "content-type": "audio/wav" } }),
    });
    const error = await tts
      .synthesize(long, { model: "m", voice: "troy" }, new AbortController().signal)
      .catch((e) => e);
    expect(error.error.kind).toBe("rate_limit");
    expect(JSON.stringify(error.error)).not.toContain(KEY);
  });
});

function aiHarness(): TtsHarness {
  let next: () => Promise<unknown> = async () => null;
  let last: TtsCall | undefined;
  const ai: AiLike = {
    run: (model, input) => {
      last = { text: String(input.text), voice: String(input.speaker), model };
      return next();
    },
  };
  return {
    make: () => createWorkersAiTextToSpeech({ ai }),
    succeed: (audio) => {
      // Aura answers with a stream.
      next = async () => new Response(audio as Uint8Array<ArrayBuffer>).body;
    },
    fail: () => {
      next = async () => {
        throw new Error("internal model error");
      };
    },
    hang: () => {
      next = () => new Promise(() => {});
    },
    lastCall: () => last,
  };
}

describe("TextToSpeech contract: Workers AI Aura (S16)", () => {
  textToSpeechContract({
    harness: aiHarness,
    voice: "asteria",
    model: "@cf/deepgram/aura-1",
    clampedFast: undefined,
    failures: ["upstream"],
  });
});

describe("server voices (S16)", () => {
  it("refuses an ElevenLabs voice id that could change the URL path, without calling out", async () => {
    let called = false;
    const tts = createElevenLabsTextToSpeech({
      baseUrl: "https://api.elevenlabs.io/v1",
      apiKey: KEY,
      fetch: async () => {
        called = true;
        return new Response("x");
      },
    });
    for (const voice of ["../user", "abc/def", "x?y=1", "a b", "short"]) {
      const error = await tts.synthesize("Hi.", { model: "m", voice }, new AbortController().signal).catch((e) => e);
      expect(error.error.kind).toBe("bad_request");
    }
    expect(called).toBe(false);
  });

  it("lists ElevenLabs voices with their accent, dropping malformed ids", async () => {
    const voices = await createElevenLabsVoices({
      baseUrl: "https://api.elevenlabs.io/v1",
      apiKey: KEY,
      fetch: async (url, init) => {
        expect(new URL(url).pathname).toBe("/v1/voices");
        expect(new Headers(init?.headers).get("xi-api-key")).toBe(KEY);
        return Response.json({
          voices: [
            { voice_id: VOICE_ID, name: "Rachel", labels: { accent: "american" } },
            { voice_id: "../../evil", name: "Bad" },
            { name: "No id" },
          ],
        });
      },
    }).voices(new AbortController().signal);
    expect(voices).toEqual([{ id: VOICE_ID, name: "Rachel", accent: "american" }]);
  });

  it("Workers AI accepts raw bytes or base64 audio too", async () => {
    for (const out of [new Uint8Array([1, 2]), { audio: btoa("\u0001\u0002") }]) {
      const audio = await createWorkersAiTextToSpeech({ ai: { run: async () => out } }).synthesize(
        "Hi.",
        { model: "m", voice: "v" },
        new AbortController().signal,
      );
      expect(new Uint8Array(await new Response(audio.stream).arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    }
  });

  it("registers every server voice engine, with providers that declare text-to-speech", () => {
    const registry = createSpeechEngineRegistry();
    const server = Object.values(TTS_ENGINES).filter((e) => e.runs === "server");
    expect(
      registry
        .listTts()
        .map((e) => e.id)
        .sort(),
    ).toEqual(server.map((e) => e.id).sort());
    for (const e of server) if (e.provider) expect(PROVIDER_PRESETS[e.provider].capabilities).toContain("tts");
    expect(Boolean(registry.tts("elevenlabs")?.createVoiceCatalog)).toBe(true);
    expect(registry.tts("groq")?.voices?.map((v) => v.id)).toEqual([
      "autumn",
      "diana",
      "hannah",
      "austin",
      "daniel",
      "troy",
    ]);
  });
});

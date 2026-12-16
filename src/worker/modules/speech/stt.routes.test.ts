import { afterEach, describe, expect, it, vi } from "vitest";
import { STT_MAX_BYTES } from "../../../shared/speech/stt-engines";
import type { AiLike } from "../../adapters/workers-ai/stt";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { WHISPER_VERBOSE, WORKERS_AI_WHISPER } from "../../test-utils/contracts/fixtures/stt";
import { readCapped } from "./stt.routes";

let env: TestEnv | undefined;
afterEach(() => {
  env?.DB.close();
  env = undefined;
  vi.unstubAllGlobals();
});

const KEY = "sk-openai-stt-secret-0123456789";
const AUDIO = new Uint8Array(2048).fill(9);

function fakeAi() {
  const calls: Record<string, unknown>[] = [];
  const ai: AiLike = {
    run: async (_model, input) => {
      calls.push(input);
      return WORKERS_AI_WHISPER;
    },
  };
  return { ai, calls };
}

const stt = (cookie: string, body: BodyInit, type = "audio/webm;codecs=opus") =>
  call(env as TestEnv, "/api/stt", { method: "POST", cookie, body, headers: { "content-type": type } });

async function addConnection(cookie: string, kind: "openai" | "groq", apiKey = KEY) {
  const res = await call(env as TestEnv, "/api/connections", {
    method: "POST",
    cookie,
    json: { kind, label: kind, apiKey },
  });
  return (await res.json()).id as string;
}

const putSettings = (cookie: string, json: unknown) =>
  call(env as TestEnv, "/api/settings", { method: "PUT", cookie, json });

describe("POST /api/stt (S14)", () => {
  it("needs a signed-in user", async () => {
    env = await createTestEnv({ AI: fakeAi().ai });
    expect((await stt("", AUDIO)).status).toBe(401);
  });

  it("refuses other content types, empty bodies and oversized recordings", async () => {
    env = await createTestEnv({ AI: fakeAi().ai });
    const { cookie } = await signUp(env, "ada@example.com");
    expect((await stt(cookie, AUDIO, "video/mp4")).status).toBe(415);
    expect((await stt(cookie, AUDIO, "text/plain")).status).toBe(415);
    expect((await stt(cookie, new Uint8Array(0))).status).toBe(400);
    const big = await stt(cookie, new Uint8Array(STT_MAX_BYTES + 1));
    expect(big.status).toBe(413);
    expect((await big.json()).error).toBe("too_large");
  });

  it("caps what it reads whatever Content-Length claims", async () => {
    const stream = (n: number) =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < n; i++) c.enqueue(new Uint8Array(1000));
          c.close();
        },
      });
    expect(await readCapped(stream(3), 2500)).toBeNull();
    expect((await readCapped(stream(2), 2500))?.byteLength).toBe(2000);
    expect((await readCapped(null, 10))?.byteLength).toBe(0);
  });

  it("with the browser engine chosen, falls back to keyless Workers AI in the saved language", async () => {
    const { ai, calls } = fakeAi();
    env = await createTestEnv({ AI: ai });
    const { cookie } = await signUp(env, "ada@example.com");
    await putSettings(cookie, { sttLanguage: "en-GB" });
    const res = await stt(cookie, AUDIO);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      text: "Hello Jarvis, what's the time?",
      language: "en",
      durationSec: 2.36,
      engine: "workers-ai",
    });
    expect(calls[0].language).toBe("en");
    expect(atob(String(calls[0].audio)).length).toBe(AUDIO.byteLength);
  });

  it("transcribes with the user's OpenAI connection and never returns the key", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "openai");
    expect(
      (await putSettings(cookie, { sttEngine: "openai", sttConnectionId: id, sttModel: "whisper-1" })).status,
    ).toBe(200);
    const upstream = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
      expect((init!.body as FormData).get("model")).toBe("whisper-1");
      return Response.json(WHISPER_VERBOSE);
    });
    vi.stubGlobal("fetch", upstream);
    const res = await stt(cookie, AUDIO);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ text: "Hello Jarvis, what's the time?", engine: "openai" });
    expect(text).not.toContain(KEY);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("maps a rejected key to a 502 the client can explain, without the key or the raw body", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "groq");
    await putSettings(cookie, { sttEngine: "groq", sttConnectionId: id });
    vi.stubGlobal("fetch", async () => new Response(`bad key ${KEY}`, { status: 401 }));
    const res = await stt(cookie, AUDIO);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(JSON.parse(text)).toMatchObject({ error: "provider_error", kind: "auth" });
    expect(text).not.toContain(KEY);
  });

  it("asks for a connection when the engine needs one and none is chosen, or it was deleted", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    await putSettings(cookie, { sttEngine: "openai" });
    const res = await stt(cookie, AUDIO);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("no_connection");

    const id = await addConnection(cookie, "openai");
    await putSettings(cookie, { sttConnectionId: id });
    expect((await call(env, `/api/connections/${id}`, { method: "DELETE", cookie })).status).toBe(204);
    const settings = await (await call(env, "/api/settings", { cookie })).json();
    expect(settings.sttConnectionId).toBeNull();
    expect((await stt(cookie, AUDIO)).status).toBe(400);
  });
});

describe("speech-to-text settings (S14)", () => {
  it("refuses another user's connection (IDOR), the wrong provider, and a browser connection", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const bob = await signUp(env, "bob@example.com");
    const bobs = await addConnection(bob.cookie, "openai");
    const groq = await addConnection(ada.cookie, "groq");
    const local = await call(env, "/api/connections", {
      method: "POST",
      cookie: ada.cookie,
      json: { kind: "ollama", label: "Local", transport: "browser", baseUrl: "http://localhost:11434/v1" },
    });
    const localId = (await local.json()).id as string;

    for (const json of [
      { sttEngine: "openai", sttConnectionId: bobs },
      { sttEngine: "openai", sttConnectionId: groq },
      { sttEngine: "openai", sttConnectionId: localId },
      { sttEngine: "workers-ai", sttConnectionId: groq },
    ]) {
      const res = await putSettings(ada.cookie, json);
      expect(res.status).toBe(400);
      expect((await res.json()).field).toBe("sttConnectionId");
    }
    expect((await putSettings(ada.cookie, { sttEngine: "groq", sttConnectionId: groq })).status).toBe(200);
  });

  it("validates the engine and language tag", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    expect((await putSettings(cookie, { sttEngine: "deepgram" })).status).toBe(400);
    expect((await putSettings(cookie, { sttLanguage: "English please" })).status).toBe(400);
    expect((await putSettings(cookie, { sttLanguage: "pt-BR" })).status).toBe(200);
  });
});

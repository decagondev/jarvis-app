import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiLike } from "../../adapters/workers-ai/stt";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv | undefined;
afterEach(() => {
  env?.DB.close();
  env = undefined;
  vi.unstubAllGlobals();
});

const KEY = "sk-voice-secret-0123456789";
const VOICE_ID = "21m00Tcm4TlvDq8ikWAM";
const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x44, 9, 9]);

function fakeAi() {
  const calls: Record<string, unknown>[] = [];
  const ai: AiLike = {
    run: async (_m, input) => {
      calls.push(input);
      return new Response(MP3).body;
    },
  };
  return { ai, calls };
}

const tts = (cookie: string, json: unknown) => call(env as TestEnv, "/api/tts", { method: "POST", cookie, json });
const putSettings = (cookie: string, json: unknown) =>
  call(env as TestEnv, "/api/settings", { method: "PUT", cookie, json });
async function addConnection(cookie: string, kind: "openai" | "elevenlabs" | "groq") {
  const res = await call(env as TestEnv, "/api/connections", {
    method: "POST",
    cookie,
    json: { kind, label: kind, apiKey: KEY },
  });
  return (await res.json()).id as string;
}

describe("POST /api/tts (S16)", () => {
  it("needs a signed-in user and validates the text length", async () => {
    env = await createTestEnv({ AI: fakeAi().ai });
    expect((await tts("", { text: "Hi" })).status).toBe(401);
    const { cookie } = await signUp(env, "ada@example.com");
    expect((await tts(cookie, { text: "   " })).status).toBe(400);
    expect((await tts(cookie, { text: "a".repeat(4001) })).status).toBe(400);
  });

  it("with the browser engine chosen, speaks with keyless Workers AI and streams MP3 back", async () => {
    const { ai, calls } = fakeAi();
    env = await createTestEnv({ AI: ai });
    const { cookie } = await signUp(env, "ada@example.com");
    const res = await tts(cookie, { text: "Hello there." });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(MP3);
    expect(calls[0]).toMatchObject({ text: "Hello there.", speaker: "asteria" });
  });

  it("speaks with the user's OpenAI key, voice and speed, never returning the key", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "openai");
    await putSettings(cookie, {
      ttsEngine: "openai",
      ttsConnectionId: id,
      ttsVoice: "nova",
      ttsRate: 1.5,
      ttsModel: "tts-1",
    });
    const upstream = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/audio/speech");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(String(init?.body))).toMatchObject({ input: "Hi.", voice: "nova", speed: 1.5, model: "tts-1" });
      return new Response(MP3, { headers: { "content-type": "audio/mpeg" } });
    });
    vi.stubGlobal("fetch", upstream);
    const res = await tts(cookie, { text: "Hi." });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-tts-engine")).toBe("openai");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(MP3);
  });

  it("speaks at the active assistant's own speed when it has one (S42)", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "openai");
    await putSettings(cookie, {
      ttsEngine: "openai",
      ttsConnectionId: id,
      ttsVoice: "nova",
      ttsRate: 1,
      ttsModel: "tts-1",
    });
    const speeds: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        speeds.push(JSON.parse(String(init?.body)).speed);
        return new Response(MP3, { headers: { "content-type": "audio/mpeg" } });
      }),
    );
    await tts(cookie, { text: "Normal." });
    const quick = await (
      await call(env, "/api/assistants", {
        method: "POST",
        cookie,
        json: { name: "Quick", systemPrompt: "Be quick.", speechRate: 1.25 },
      })
    ).json();
    await putSettings(cookie, { assistantId: quick.id });
    await tts(cookie, { text: "Faster." });
    expect(speeds).toEqual([1, 1.25]);
  });

  it("previews another voice without saving it, and falls back from a voice the engine doesn't have", async () => {
    const { ai, calls } = fakeAi();
    env = await createTestEnv({ AI: ai });
    const { cookie } = await signUp(env, "ada@example.com");
    await putSettings(cookie, { ttsEngine: "workers-ai", ttsVoice: "nova" });
    await tts(cookie, { text: "Preview.", voice: "helios" });
    await tts(cookie, { text: "Saved." });
    expect(calls.map((c) => c.speaker)).toEqual(["helios", "asteria"]);
    expect((await (await call(env, "/api/settings", { cookie })).json()).ttsVoice).toBe("nova");
  });

  it("samples an engine and voice before they're saved, with the user's own connection, counted in usage (S43)", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const groq = await addConnection(cookie, "groq");
    const upstream = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.groq.com/openai/v1/audio/speech");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(String(init?.body))).toMatchObject({
        input: "Sample.",
        voice: "troy",
        model: "canopylabs/orpheus-v1-english",
        response_format: "wav",
      });
      return new Response(new Uint8Array([1, 2]), { headers: { "content-type": "audio/wav" } });
    });
    vi.stubGlobal("fetch", upstream);
    const res = await tts(cookie, { text: "Sample.", engine: "groq", connectionId: groq, voice: "troy" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-tts-engine")).toBe("groq");
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect((await (await call(env, "/api/settings", { cookie })).json()).ttsEngine).toBe("browser");
    const usage = await (await call(env, "/api/usage?days=30", { cookie })).json();
    expect(usage.bySpeech).toMatchObject([{ kind: "tts", engine: "groq", requests: 1, characters: 7 }]);
  });

  it("won't sample with another user's connection or one for another provider (S43)", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const bob = await signUp(env, "bob@example.com");
    const bobs = await addConnection(bob.cookie, "groq");
    const openai = await addConnection(ada.cookie, "openai");
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    for (const connectionId of [bobs, openai]) {
      const res = await tts(ada.cookie, { text: "Hi.", engine: "groq", connectionId, voice: "troy" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("no_connection");
    }
    expect((await tts(ada.cookie, { text: "Hi.", engine: "nope" })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("ElevenLabs needs a chosen voice; a rejected key becomes a 502 without the key or body", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "elevenlabs");
    await putSettings(cookie, { ttsEngine: "elevenlabs", ttsConnectionId: id });
    const none = await tts(cookie, { text: "Hi." });
    expect(none.status).toBe(400);
    expect((await none.json()).error).toBe("no_voice");

    await putSettings(cookie, { ttsVoice: VOICE_ID });
    vi.stubGlobal("fetch", async () => new Response(`invalid key ${KEY}`, { status: 401 }));
    const res = await tts(cookie, { text: "Hi." });
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(JSON.parse(text)).toMatchObject({ error: "provider_error", kind: "auth" });
    expect(text).not.toContain(KEY);
  });

  it("asks for a connection when the engine needs one", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    await putSettings(cookie, { ttsEngine: "openai" });
    const res = await tts(cookie, { text: "Hi." });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("no_connection");
  });
});

describe("GET /api/tts/voices (S16)", () => {
  it("lists a fixed catalogue, or the user's ElevenLabs voices fetched with their key", async () => {
    env = await createTestEnv({ AI: fakeAi().ai });
    const { cookie } = await signUp(env, "ada@example.com");
    const aura = await (await call(env, "/api/tts/voices", { cookie })).json();
    expect(aura.engine).toBe("workers-ai");
    expect(aura.voices[0]).toEqual({ id: "asteria", name: "Asteria", accent: "American" });

    const id = await addConnection(cookie, "elevenlabs");
    await putSettings(cookie, { ttsEngine: "elevenlabs", ttsConnectionId: id });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.elevenlabs.io/v1/voices");
      expect(new Headers(init?.headers).get("xi-api-key")).toBe(KEY);
      return Response.json({ voices: [{ voice_id: VOICE_ID, name: "Rachel", labels: { accent: "american" } }] });
    });
    const eleven = await (await call(env, "/api/tts/voices", { cookie })).json();
    expect(eleven).toEqual({ engine: "elevenlabs", voices: [{ id: VOICE_ID, name: "Rachel", accent: "american" }] });
  });
});

describe("text-to-speech settings (S16)", () => {
  it("refuses another user's connection (IDOR), the wrong provider, and clears when the connection goes", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const bob = await signUp(env, "bob@example.com");
    const bobs = await addConnection(bob.cookie, "elevenlabs");
    const adaOpenAI = await addConnection(ada.cookie, "openai");
    for (const json of [
      { ttsEngine: "elevenlabs", ttsConnectionId: bobs },
      { ttsEngine: "elevenlabs", ttsConnectionId: adaOpenAI },
      { ttsEngine: "workers-ai", ttsConnectionId: adaOpenAI },
    ]) {
      const res = await putSettings(ada.cookie, json);
      expect(res.status).toBe(400);
      expect((await res.json()).field).toBe("ttsConnectionId");
    }
    expect((await putSettings(ada.cookie, { ttsEngine: "openai", ttsConnectionId: adaOpenAI })).status).toBe(200);
    await call(env, `/api/connections/${adaOpenAI}`, { method: "DELETE", cookie: ada.cookie });
    expect((await (await call(env, "/api/settings", { cookie: ada.cookie })).json()).ttsConnectionId).toBeNull();
  });
});

describe("assistant voices (S22)", () => {
  it("speaks with the active assistant's voice, a named one's for previews, and lists voices from the user's own settings", async () => {
    const { ai, calls } = fakeAi();
    env = await createTestEnv({ AI: ai });
    const { cookie } = await signUp(env, "ada@example.com");
    const api = (path: string, json?: unknown, method = json ? "POST" : "GET") =>
      call(env as TestEnv, `/api/assistants${path}`, { method, cookie, json });
    const jarvis = (await (await api("")).json()).assistants[0];
    const tutor = await (
      await api("", { name: "Tutor", systemPrompt: "Teach.", ttsEngine: "workers-ai", ttsVoice: "athena" })
    ).json();
    await tts(cookie, { text: "One." });
    expect(calls.at(-1)).toMatchObject({ speaker: "asteria" }); // Jarvis inherits the settings
    await putSettings(cookie, { assistantId: tutor.id });
    await tts(cookie, { text: "Two." });
    expect(calls.at(-1)).toMatchObject({ speaker: "athena" });
    await tts(cookie, { text: "Three.", assistantId: jarvis.id });
    expect(calls.at(-1)).toMatchObject({ speaker: "asteria" });
    // Someone else's assistant id is ignored: the caller's active assistant speaks.
    const bob = (await signUp(env, "bob@example.com")).cookie;
    await call(env as TestEnv, "/api/tts", {
      method: "POST",
      cookie: bob,
      json: { text: "Four.", assistantId: tutor.id },
    });
    expect(calls.at(-1)).toMatchObject({ speaker: "asteria" });
    const voices = await (await call(env as TestEnv, `/api/tts/voices?assistantId=${tutor.id}`, { cookie })).json();
    expect(voices.engine).toBe("workers-ai");
  });
});

describe("POST /api/tts retries (S27)", () => {
  it("tries again after a busy provider, but never after a refused key", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie, "openai");
    await putSettings(cookie, { ttsEngine: "openai", ttsConnectionId: id, ttsVoice: "nova" });
    const statuses = [503, 200];
    const busy = vi.fn(async () => {
      const status = statuses.shift() ?? 200;
      return status === 200
        ? new Response(MP3, { headers: { "content-type": "audio/mpeg" } })
        : new Response("busy", { status });
    });
    vi.stubGlobal("fetch", busy);
    const res = await tts(cookie, { text: "Hello." });
    expect(res.status).toBe(200);
    expect(busy).toHaveBeenCalledTimes(2);

    const refused = vi.fn(async () => new Response("no", { status: 401 }));
    vi.stubGlobal("fetch", refused);
    expect((await tts(cookie, { text: "Hello." })).status).toBe(502);
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it("answers 429 once the user passes the speech limit", async () => {
    env = await createTestEnv({ AI: fakeAi().ai });
    const { cookie } = await signUp(env, "ada@example.com");
    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();
    const start = Date.now() - (Date.now() % 60_000);
    for (const w of [start, start + 60_000])
      env.DB.exec(`INSERT INTO rate_limits VALUES ('${user?.id}', 'tts', ${w}, 240)`);
    const res = await tts(cookie, { text: "Hi" });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeSse } from "../../../shared/streaming/sse";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { openAIWire } from "../../test-utils/contracts/chat-model.contract";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
});

const KEY = "sk-test-0123456789abcd";

async function seed() {
  env = await createTestEnv();
  const user = async (email: string) => (await signUp(env, email)).cookie;
  const ada = await user("ada@example.com");
  const bob = await user("bob@example.com");
  const connect = async (cookie: string, json: unknown) =>
    (await (await call(env, "/api/connections", { method: "POST", cookie, json })).json()).id as string;
  const groq = await connect(ada, { kind: "groq", label: "Fast", apiKey: KEY });
  const openai = await connect(ada, { kind: "openai", label: "Main", apiKey: KEY });
  const bobs = await connect(bob, { kind: "groq", label: "Bob's", apiKey: KEY });
  await call(env, "/api/settings", {
    method: "PUT",
    cookie: ada,
    json: { defaultConnectionId: groq, defaultModelId: "llama-x" },
  });
  return { ada, bob, groq, openai, bobs };
}

const api = (cookie: string, path: string, init: { method?: string; json?: unknown } = {}) =>
  call(env, `/api/assistants${path}`, { cookie, ...init });
const list = async (cookie: string) => (await api(cookie, "")).json();
const CODER = { name: "Coder", systemPrompt: "You write code. Be terse.", temperature: 0.2 };

describe("/api/assistants (S22)", () => {
  it("creates the default Jarvis once and makes it active", async () => {
    const { ada } = await seed();
    const first = await list(ada);
    expect(first.assistants).toHaveLength(1);
    expect(first.assistants[0]).toMatchObject({ name: "Jarvis", connectionId: null, ttsEngine: null, wakeWord: null });
    expect(first.assistants[0].systemPrompt).toMatch(/You are Jarvis/);
    expect(first.activeId).toBe(first.assistants[0].id);
    expect((await list(ada)).assistants).toHaveLength(1);
  });

  it("creates, updates and deletes, keeping at least one", async () => {
    const { ada, groq, openai } = await seed();
    const jarvis = (await list(ada)).assistants[0];
    const res = await api(ada, "", {
      method: "POST",
      json: {
        ...CODER,
        connectionId: groq,
        modelId: "llama-big",
        ttsEngine: "openai",
        ttsConnectionId: openai,
        ttsVoice: "onyx",
        wakeWord: false,
      },
    });
    expect(res.status).toBe(201);
    const coder = await res.json();
    expect(coder).toMatchObject({
      name: "Coder",
      temperature: 0.2,
      modelId: "llama-big",
      ttsVoice: "onyx",
      wakeWord: false,
    });
    const patched = await (await api(ada, `/${coder.id}`, { method: "PATCH", json: { connectionId: null } })).json();
    expect(patched).toMatchObject({ connectionId: null, modelId: null }); // the model goes with its connection
    expect((await api(ada, `/${coder.id}`, { method: "DELETE" })).status).toBe(204);
    const last = await api(ada, `/${jarvis.id}`, { method: "DELETE" });
    expect(last.status).toBe(409);
    expect(await last.json()).toMatchObject({ error: "last_assistant" });
    for (const json of [
      { name: "", systemPrompt: "x" },
      { name: "A", systemPrompt: " " },
      { ...CODER, temperature: 3 },
      { ...CODER, modelId: "m", connectionId: null },
    ]) {
      expect((await api(ada, "", { method: "POST", json })).status).toBe(400);
    }
  });

  it("an assistant can only use the owner's own connections, of the right provider (IDOR)", async () => {
    const { ada, groq, bobs } = await seed();
    const bad = await api(ada, "", { method: "POST", json: { ...CODER, connectionId: bobs, modelId: "m" } });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ field: "connectionId" });
    const wrongKind = await api(ada, "", {
      method: "POST",
      json: { ...CODER, ttsEngine: "openai", ttsConnectionId: groq },
    });
    expect(await wrongKind.json()).toMatchObject({ field: "ttsConnectionId" });
    const jarvis = (await list(ada)).assistants[0];
    const patch = await api(ada, `/${jarvis.id}`, {
      method: "PATCH",
      json: { sttEngine: "openai", sttConnectionId: bobs },
    });
    expect(patch.status).toBe(400);
  });

  it("never reads, changes, exports, deletes or activates another user's assistant (IDOR)", async () => {
    const { ada, bob } = await seed();
    const jarvis = (await list(ada)).assistants[0];
    await api(ada, "", { method: "POST", json: CODER }); // so Ada's isn't her last
    for (const [method, path, json] of [
      ["PATCH", `/${jarvis.id}`, { name: "Mine now" }],
      ["DELETE", `/${jarvis.id}`, undefined],
      ["GET", `/${jarvis.id}/export`, undefined],
    ] as const) {
      expect((await api(bob, path, { method, json })).status, `${method} ${path}`).toBe(404);
    }
    expect((await list(bob)).assistants.map((a: { id: string }) => a.id)).not.toContain(jarvis.id);
    const activate = await call(env, "/api/settings", { method: "PUT", cookie: bob, json: { assistantId: jarvis.id } });
    expect(activate.status).toBe(400);
    expect((await list(ada)).assistants[0]).toMatchObject({ name: "Jarvis" });
    expect((await call(env, "/api/assistants")).status).toBe(401);
  });

  it("exports a portable file with no ids or keys, and imports it matching connections by provider and name", async () => {
    const { ada, bob, groq, openai } = await seed();
    const coder = await (
      await api(ada, "", {
        method: "POST",
        json: {
          ...CODER,
          connectionId: groq,
          modelId: "llama-big",
          ttsEngine: "openai",
          ttsConnectionId: openai,
          ttsVoice: "onyx",
          voiceStyle: "brief",
          speakLimit: "paragraph",
          speechRate: 1.25,
        },
      })
    ).json();
    const res = await api(ada, `/${coder.id}/export`);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="Coder.jarvis.json"');
    const text = await res.text();
    for (const secret of [groq, openai, coder.id, KEY, "sk-", "abcd"]) expect(text).not.toContain(secret);
    const file = JSON.parse(text);
    expect(file).toMatchObject({
      format: "jarvis-assistant",
      version: 1,
      name: "Coder",
      model: { connection: { provider: "groq", label: "Fast" }, modelId: "llama-big" },
      voice: { engine: "openai", connection: { provider: "openai", label: "Main" }, voice: "onyx" },
      voiceStyle: "brief",
    });

    const mine = await (await api(ada, "/import", { method: "POST", json: file })).json();
    expect(mine.unmatched).toEqual([]);
    expect(mine.assistant).toMatchObject({
      name: "Coder",
      connectionId: groq,
      ttsConnectionId: openai,
      ttsEngine: "openai",
      voiceStyle: "brief",
      speakLimit: "paragraph",
      speechRate: 1.25,
    });
    for (const speechRate of [2, 0.5])
      expect((await api(ada, "", { method: "POST", json: { ...CODER, name: "Off speed", speechRate } })).status).toBe(
        400,
      );
    // A file from before S40 has no voice style and imports as conversational.
    const { voiceStyle: _dropped, ...older } = file;
    expect((await (await api(ada, "/import", { method: "POST", json: older })).json()).assistant.voiceStyle).toBe(
      "conversational",
    );
    // Bob has no "Main" OpenAI connection: the voice engine falls back to his settings, and he's told.
    const his = await (await api(bob, "/import", { method: "POST", json: file })).json();
    expect(his.assistant).toMatchObject({ connectionId: null, modelId: null, ttsEngine: null, ttsVoice: "onyx" });
    expect(his.unmatched).toEqual(["model (Fast)", "voice (Main)"]);
    expect((await api(ada, "/import", { method: "POST", json: { ...file, format: "other" } })).status).toBe(400);
  });
});

async function events(res: Response) {
  const out: { event: string; data: Record<string, unknown> }[] = [];
  for await (const m of decodeSse(res.body as ReadableStream<Uint8Array>))
    out.push({ event: m.event, data: JSON.parse(m.data) });
  return out;
}

describe("assistants in a conversation (S22)", () => {
  function stubProvider() {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(openAIWire.reply(["Hi"]), { headers: { "content-type": "text/event-stream" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  const sent = (fetchMock: ReturnType<typeof stubProvider>, i = -1) =>
    JSON.parse(String(fetchMock.mock.calls.at(i)?.[1]?.body)) as {
      model: string;
      temperature?: number;
      messages: { role: string; content: string }[];
    };

  it("a new conversation runs with the chosen assistant's persona, model and temperature, and records it", async () => {
    const { ada, groq } = await seed();
    const coder = await (
      await api(ada, "", { method: "POST", json: { ...CODER, connectionId: groq, modelId: "llama-big" } })
    ).json();
    const fetchMock = stubProvider();
    const evs = await events(
      await call(env, "/api/chat", { method: "POST", cookie: ada, json: { content: "Hi", assistantId: coder.id } }),
    );
    const body = sent(fetchMock);
    // The assistant's instructions lead the system prompt; the tool guidance (S23) follows them.
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content.startsWith(CODER.systemPrompt)).toBe(true);
    expect(body.temperature).toBe(0.2);
    expect(body.model).toBe("llama-big");
    const conversationId = evs[0].data.conversationId as string;
    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie: ada })).json();
    expect(detail.assistantId).toBe(coder.id);

    // Switching the active assistant doesn't change an existing conversation's persona.
    const jarvis = (await list(ada)).assistants[0];
    const put = await call(env, "/api/settings", { method: "PUT", cookie: ada, json: { assistantId: jarvis.id } });
    expect(await put.json()).toMatchObject({ assistantId: jarvis.id });
    await events(
      await call(env, "/api/chat", { method: "POST", cookie: ada, json: { conversationId, content: "Again" } }),
    );
    expect(sent(fetchMock).messages[0].content.startsWith(CODER.systemPrompt)).toBe(true);
    // A new one uses the active assistant (Jarvis, with the default model and no temperature).
    const fresh = await call(env, "/api/chat", { method: "POST", cookie: ada, json: { content: "New" } });
    expect(fresh.status).toBe(200);
    await events(fresh);
    expect(sent(fetchMock).messages[0].content).toMatch(/You are Jarvis/);
    expect(sent(fetchMock).model).toBe("llama-x");
    expect(sent(fetchMock).temperature).toBeUndefined();
  });

  it("refuses another user's assistant for a new conversation, and browser-direct turns get the persona", async () => {
    const { ada, bob } = await seed();
    const jarvis = (await list(ada)).assistants[0];
    const res = await call(env, "/api/chat", {
      method: "POST",
      cookie: bob,
      json: { content: "Hi", assistantId: jarvis.id },
    });
    expect(res.status).toBe(404);
    const turn = await call(env, "/api/conversations/turns", {
      method: "POST",
      cookie: bob,
      json: { content: "Hi", assistantId: jarvis.id },
    });
    expect(turn.status).toBe(404);
    const coder = await (await api(ada, "", { method: "POST", json: CODER })).json();
    const mine = await (
      await call(env, "/api/conversations/turns", {
        method: "POST",
        cookie: ada,
        json: { content: "Hi", assistantId: coder.id },
      })
    ).json();
    expect(mine.persona).toEqual({ system: CODER.systemPrompt, temperature: 0.2 });
    expect(mine.conversation.assistantId).toBe(coder.id);
  });
});

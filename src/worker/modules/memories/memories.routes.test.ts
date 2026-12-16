import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_MEMORIES } from "../../../shared/ports/memory";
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
  const ada = (await signUp(env, "ada@example.com")).cookie;
  const bob = (await signUp(env, "bob@example.com")).cookie;
  const conn = await (
    await call(env, "/api/connections", {
      method: "POST",
      cookie: ada,
      json: { kind: "groq", label: "Fast", apiKey: KEY },
    })
  ).json();
  await call(env, "/api/settings", {
    method: "PUT",
    cookie: ada,
    json: { defaultConnectionId: conn.id, defaultModelId: "llama-x" },
  });
  const jarvis = (await (await call(env, "/api/assistants", { cookie: ada })).json()).assistants[0];
  const diary = await (
    await call(env, "/api/assistants", {
      method: "POST",
      cookie: ada,
      json: { name: "Diary", systemPrompt: "Keep my diary.", memoryScope: "own" },
    })
  ).json();
  return { ada, bob, jarvis, diary };
}

const api = (cookie: string, path: string, init: { method?: string; json?: unknown } = {}) =>
  call(env, `/api/memories${path}`, { cookie, ...init });
const all = async (cookie: string) =>
  (await (await api(cookie, "")).json()).memories as { id: string; content: string; assistantId: string | null }[];
const remember = (cookie: string, content: string, assistantId?: string) =>
  api(cookie, `/scope${assistantId ? `?assistantId=${assistantId}` : ""}`, { method: "POST", json: { content } });

describe("memories (S24)", () => {
  it("saves to the assistant's scope, lists, edits and deletes, newest first", async () => {
    const { ada, diary } = await seed();
    expect((await remember(ada, "Prefers tea")).status).toBe(201);
    expect((await remember(ada, "Went running today", diary.id)).status).toBe(201);
    const listed = await all(ada);
    expect(listed.map((m) => [m.content, m.assistantId])).toEqual([
      ["Went running today", diary.id],
      ["Prefers tea", null],
    ]);
    const tea = listed[1];
    const edited = await api(ada, `/${tea.id}`, { method: "PATCH", json: { content: "  Prefers green tea " } });
    expect(await edited.json()).toMatchObject({ content: "Prefers green tea" });
    expect((await api(ada, `/${tea.id}`, { method: "PATCH", json: { content: " " } })).status).toBe(400);
    expect((await api(ada, `/${tea.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await all(ada)).map((m) => m.content)).toEqual(["Went running today"]);
    expect(await (await api(ada, "", { method: "DELETE" })).json()).toEqual({ deleted: 1 });
    expect(await all(ada)).toEqual([]);
  });

  it("keeps an assistant's own memories apart from the shared ones", async () => {
    const { ada, jarvis, diary } = await seed();
    await remember(ada, "Prefers tea");
    await remember(ada, "Ran 5k", diary.id);
    const scope = async (assistantId: string) =>
      (await (await api(ada, `/scope?assistantId=${assistantId}`)).json()).memories.map(
        (m: { content: string }) => m.content,
      );
    expect(await scope(jarvis.id)).toEqual(["Prefers tea"]);
    expect(await scope(diary.id)).toEqual(["Ran 5k"]);
    // Forgetting through one scope can't reach the other's memories.
    const shared = (await all(ada)).find((m) => m.content === "Prefers tea");
    expect((await api(ada, `/scope/${shared?.id}?assistantId=${diary.id}`, { method: "DELETE" })).status).toBe(404);
    expect(await scope(jarvis.id)).toEqual(["Prefers tea"]);
  });

  it("never lets one user read, change or delete another's memories (IDOR)", async () => {
    const { ada, bob, diary } = await seed();
    await remember(ada, "Secret plan");
    const mine = (await all(ada))[0];
    expect(await all(bob)).toEqual([]);
    expect((await api(bob, `/${mine.id}`, { method: "PATCH", json: { content: "pwned" } })).status).toBe(404);
    expect((await api(bob, `/${mine.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await api(bob, `/scope/${mine.id}`, { method: "DELETE" })).status).toBe(404);
    expect(await (await api(bob, "", { method: "DELETE" })).json()).toEqual({ deleted: 0 });
    // Naming someone else's assistant gets nothing.
    expect((await api(bob, `/scope?assistantId=${diary.id}`)).status).toBe(404);
    expect((await remember(bob, "Planted", diary.id)).status).toBe(404);
    expect((await all(ada)).map((m) => m.content)).toEqual(["Secret plan"]);
  });

  it("refuses new memories past the limit", async () => {
    const { ada } = await seed();
    env.DB.exec(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${MAX_MEMORIES - 1})
       INSERT INTO memories (id, user_id, assistant_id, content, created_at, updated_at)
       SELECT 'm' || i, (SELECT id FROM user WHERE email = 'ada@example.com'), NULL, 'Fact ' || i, 0, 0 FROM n`,
    );
    const res = await remember(ada, "One too many");
    expect(res.status).toBe(409);
  });

  it("deletes an assistant's own memories with it, and keeps the shared ones", async () => {
    const { ada, diary } = await seed();
    await remember(ada, "Prefers tea");
    await remember(ada, "Ran 5k", diary.id);
    await call(env, `/api/assistants/${diary.id}`, { method: "DELETE", cookie: ada });
    expect((await all(ada)).map((m) => m.content)).toEqual(["Prefers tea"]);
  });

  it("requires a session", async () => {
    env = await createTestEnv();
    expect((await call(env, "/api/memories")).status).toBe(401);
  });
});

describe("memory in a chat turn (S24)", () => {
  function provider(firstSse: string) {
    const bodies: { messages: { role: string; content: string }[]; tools?: unknown[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(bodies.length === 1 ? firstSse : openAIWire.reply(["Noted."]), {
          headers: { "content-type": "text/event-stream" },
        });
      }),
    );
    return bodies;
  }
  const chat = async (cookie: string, content: string) => {
    const res = await call(env, "/api/chat", { method: "POST", cookie, json: { content } });
    for await (const _ of decodeSse(res.body as ReadableStream<Uint8Array>));
  };

  it("saves only when the model calls remember, and gives later turns the memory", async () => {
    const { ada } = await seed();
    provider(openAIWire.reply(["Hello."]));
    await chat(ada, "I prefer tea, by the way");
    expect(await all(ada)).toEqual([]); // nothing remembered without the tool

    provider(openAIWire.toolCall("call_1", "remember", '{"fact":"Prefers tea"}'));
    await chat(ada, "Remember that I prefer tea");
    expect((await all(ada)).map((m) => [m.content, m.assistantId])).toEqual([["Prefers tea", null]]);

    const next = provider(openAIWire.reply(["Tea, then."]));
    await chat(ada, "What should I drink?");
    expect(next[0].messages[0].content).toContain("Things the user has asked you to remember");
    expect(next[0].messages[0].content).toContain("Prefers tea");
  });

  it("gives an assistant with its own memory only its own, and saves to it", async () => {
    const { ada, diary } = await seed();
    await remember(ada, "Prefers tea");
    await call(env, "/api/settings", { method: "PUT", cookie: ada, json: { assistantId: diary.id } });
    const bodies = provider(openAIWire.toolCall("call_1", "remember", '{"fact":"Ran 5k"}'));
    await chat(ada, "Note that I ran 5k");
    expect(bodies[0].messages[0].content).not.toContain("Prefers tea");
    expect((await all(ada)).find((m) => m.content === "Ran 5k")?.assistantId).toBe(diary.id);
  });
});

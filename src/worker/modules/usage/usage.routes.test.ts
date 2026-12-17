import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeSse } from "../../../shared/streaming/sse";
import type { AiLike } from "../../adapters/workers-ai/stt";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { openAIWire } from "../../test-utils/contracts/chat-model.contract";
import { WORKERS_AI_WHISPER } from "../../test-utils/contracts/fixtures/stt";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
});

const fakeAi = (): AiLike => ({
  run: async (model) =>
    String(model).includes("whisper") ? WORKERS_AI_WHISPER : new Response(new Uint8Array([1, 2])).body,
});

async function setup() {
  env = await createTestEnv({ AI: fakeAi() });
  const ada = (await signUp(env, "ada@example.com")).cookie;
  const bob = (await signUp(env, "bob@example.com")).cookie;
  const conn = await (
    await call(env, "/api/connections", {
      method: "POST",
      cookie: ada,
      json: { kind: "openai", label: "Cloud", apiKey: "sk-test-0123456789abcd" },
    })
  ).json();
  await call(env, "/api/settings", {
    method: "PUT",
    cookie: ada,
    json: { defaultConnectionId: conn.id, defaultModelId: "gpt-4o" },
  });
  return { ada, bob };
}

/** One server chat turn, the provider reporting 7 tokens in and 2 out. */
async function chatTurn(cookie: string, content = "Hello") {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(openAIWire.reply(["Hi", " there."]), {
          headers: { "content-type": "text/event-stream" },
        }),
    ),
  );
  const res = await call(env, "/api/chat", { method: "POST", cookie, json: { content } });
  let conversationId = "";
  for await (const e of decodeSse(res.body as ReadableStream<Uint8Array>)) {
    if (e.event === "meta") conversationId = JSON.parse(e.data).conversationId;
  }
  return conversationId;
}

const summary = async (cookie: string, q = "days=30") => (await call(env, `/api/usage?${q}`, { cookie })).json();

describe("usage records (S26)", () => {
  it("records a server chat turn with tokens, latency and an estimated cost", async () => {
    const { ada } = await setup();
    await chatTurn(ada);
    const s = await summary(ada);
    expect(s.totals).toMatchObject({ turns: 1, inputTokens: 7, outputTokens: 2, unpriced: 0 });
    // gpt-4o at $2.50 / $10 per million tokens: 7 × 2.5 + 2 × 10 = 37.5 millionths of a dollar.
    expect(s.totals.costUsd).toBe(0.000038);
    expect(s.byModel[0]).toMatchObject({ provider: "openai", model: "gpt-4o", turns: 1 });
    expect(s.byModel[0].ttft.samples).toBe(1);
    expect(s.byModel[0].total.samples).toBe(1);
    expect(s.pricesAsOf).toMatch(/2026/);
  });

  it("records a browser-direct turn as the page measured it", async () => {
    const { ada } = await setup();
    const turn = await (
      await call(env, "/api/conversations/turns", { method: "POST", cookie: ada, json: { content: "Hi" } })
    ).json();
    const saved = await call(env, `/api/conversations/${turn.conversation.id}/messages`, {
      method: "POST",
      cookie: ada,
      json: {
        content: "Local hello",
        partial: false,
        providerKind: "ollama",
        modelId: "llama3.2",
        ttftMs: 120,
        latencyMs: 800,
        inputTokens: 30,
        outputTokens: 5,
      },
    });
    expect(saved.status).toBe(201);
    const s = await summary(ada);
    expect(s.byModel[0]).toMatchObject({ provider: "ollama", model: "llama3.2", costUsd: 0, unpriced: 0 });
    expect(s.byModel[0].ttft).toEqual({ p50: 120, p95: 120, samples: 1 });
  });

  it("records server speech: seconds transcribed and characters spoken", async () => {
    const { ada } = await setup();
    const stt = await call(env, "/api/stt", {
      method: "POST",
      cookie: ada,
      body: new Uint8Array(2048).fill(9),
      headers: { "content-type": "audio/webm" },
    });
    expect(stt.status).toBe(200);
    expect((await call(env, "/api/tts", { method: "POST", cookie: ada, json: { text: "Hello there." } })).status).toBe(
      200,
    );
    const s = await summary(ada);
    expect(s.bySpeech.map((r: { kind: string; engine: string }) => `${r.kind}:${r.engine}`).sort()).toEqual([
      "stt:workers-ai",
      "tts:workers-ai",
    ]);
    const spoken = s.bySpeech.find((r: { kind: string }) => r.kind === "tts");
    expect(spoken.characters).toBe(12);
    // The server's time to first audio for its engine (S43).
    expect(spoken.firstAudio.samples).toBe(1);
    expect(spoken.firstAudio.p50).toBeGreaterThanOrEqual(0);
  });

  it("adds the page's time to first audio to the newest turn, once, for its owner only", async () => {
    const { ada, bob } = await setup();
    const conversationId = await chatTurn(ada);
    const post = (cookie: string, ms: number) =>
      call(env, "/api/usage/first-audio", { method: "POST", cookie, json: { conversationId, ms } });
    expect((await post(bob, 900)).status).toBe(404);
    expect((await post(ada, 900)).status).toBe(204);
    expect((await post(ada, 50)).status).toBe(404);
    expect((await summary(ada)).totals.firstAudio).toEqual({ p50: 900, p95: 900, samples: 1 });
    expect(
      (await call(env, "/api/usage/first-audio", { method: "POST", cookie: ada, json: { conversationId, ms: -1 } }))
        .status,
    ).toBe(400);
  });
});

describe("the usage dashboard API (S26)", () => {
  it("is for signed-in users, scoped to the caller, and checks the period", async () => {
    const { ada, bob } = await setup();
    await chatTurn(ada);
    expect((await call(env, "/api/usage")).status).toBe(401);
    expect((await call(env, "/api/usage/export")).status).toBe(401);
    expect((await summary(bob)).totals.turns).toBe(0);
    expect((await call(env, "/api/usage?days=12", { cookie: ada })).status).toBe(400);
    expect((await summary(ada, "days=7&timeZone=Not/AZone")).timeZone).toBe("UTC");
  });

  it("exports the caller's events as a CSV download", async () => {
    const { ada, bob } = await setup();
    await chatTurn(ada);
    const res = await call(env, "/api/usage/export?days=7", { cookie: ada });
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="jarvis-usage-7d-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const lines = (await res.text()).trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/,chat,server,openai,gpt-4o,7,2,,,\d+,\d+,,0\.000038,0,send$/);
    const theirs = (await (await call(env, "/api/usage/export?days=7", { cookie: bob })).text())
      .trimEnd()
      .split("\r\n");
    expect(theirs).toHaveLength(1);
  });

  it("keeps usage when the conversation is deleted, and deletes it with the user", async () => {
    const { ada } = await setup();
    const conversationId = await chatTurn(ada);
    await call(env, `/api/conversations/${conversationId}`, { method: "DELETE", cookie: ada });
    expect((await summary(ada)).totals.turns).toBe(1);
    env.DB.exec("DELETE FROM user WHERE email = 'ada@example.com'");
    const left = env.DB.prepare("SELECT COUNT(*) AS n FROM usage_events").first() as unknown;
    expect(await left).toMatchObject({ n: 0 });
  });

  it("never fails a turn when usage can't be written", async () => {
    const { ada } = await setup();
    env.DB.exec("DROP TABLE usage_events");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const conversationId = await chatTurn(ada);
    const saved = await (await call(env, `/api/conversations/${conversationId}`, { cookie: ada })).json();
    expect(saved.messages.at(-1)).toMatchObject({ role: "assistant", content: "Hi there." });
    expect(errors).toHaveBeenCalledWith("usage: could not record an event", expect.any(String));
  });
});

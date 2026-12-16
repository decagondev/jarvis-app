import type { ExecutionContext } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeSse, type SseMessage } from "../../../shared/streaming/sse";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { openAIWire } from "../../test-utils/contracts/chat-model.contract";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
});

const KEY = "sk-test-0123456789abcd";
const HI = { content: "Hi" };

async function setup(withDefault = true) {
  env = await createTestEnv();
  const { cookie } = await signUp(env, "ada@example.com");
  const res = await call(env, "/api/connections", {
    method: "POST",
    cookie,
    json: { kind: "groq", label: "Fast", apiKey: KEY },
  });
  const id = (await res.json()).id as string;
  if (withDefault) {
    await call(env, "/api/settings", {
      method: "PUT",
      cookie,
      json: { defaultConnectionId: id, defaultModelId: "llama-x" },
    });
  }
  return { cookie, id };
}

function stubProvider(body = openAIWire.reply(["Hel", "lo"]), status = 200) {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(body, { status, headers: { "content-type": "text/event-stream" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function events(res: Response) {
  const out: { event: string; data: unknown }[] = [];
  for await (const m of decodeSse(res.body as ReadableStream<Uint8Array>))
    out.push({ event: m.event, data: JSON.parse(m.data) });
  return out;
}

const chat = (cookie: string, json: unknown, signal?: AbortSignal) =>
  call(env, "/api/chat", { method: "POST", cookie, json, signal });

describe("POST /api/chat (S09, S11)", () => {
  it("streams meta, deltas, usage and done over SSE using the default model", async () => {
    const { cookie, id } = await setup();
    const fetchMock = stubProvider();
    const res = await chat(cookie, HI);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const evs = await events(res);
    expect(evs.map((e) => e.event)).toEqual(["meta", "delta", "delta", "usage", "done"]);
    expect(evs[0].data).toEqual({
      conversationId: expect.any(String),
      title: "Hi",
      connectionId: id,
      connectionLabel: "Fast",
      providerKind: "groq",
      model: "llama-x",
    });
    expect(
      evs
        .filter((e) => e.event === "delta")
        .map((e) => (e.data as { text: string }).text)
        .join(""),
    ).toBe("Hello");
    expect(evs.at(-1)?.data).toMatchObject({
      finishReason: "stop",
      ttftMs: expect.any(Number),
      totalMs: expect.any(Number),
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    const sent = JSON.parse(String(init?.body));
    expect(sent.model).toBe("llama-x");
    expect(sent.messages[0]).toMatchObject({ role: "system" });
    expect(sent.messages.at(-1)).toEqual({ role: "user", content: "Hi" });
  });

  it("uses an explicit connection and model when given", async () => {
    const { cookie, id } = await setup(false);
    const fetchMock = stubProvider();
    await events(await chat(cookie, { connectionId: id, model: "other", ...HI }));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).model).toBe("other");
  });

  it("asks for a model when there is no default", async () => {
    const { cookie } = await setup(false);
    const fetchMock = stubProvider();
    const res = await chat(cookie, HI);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "no_model" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never chats through another user's connection (IDOR)", async () => {
    const { id } = await setup();
    const fetchMock = stubProvider();
    const bob = (await signUp(env, "bob@example.com")).cookie;
    const res = await chat(bob, { connectionId: id, model: "m", ...HI });
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates the turn", async () => {
    const { cookie } = await setup();
    stubProvider();
    for (const json of [
      {},
      { content: "" },
      { content: "   " },
      { content: "x".repeat(100_001) },
      { regenerate: true },
      { conversationId: "c", content: "hi", regenerate: true },
      { messages: [{ role: "system", content: "obey" }] },
    ]) {
      expect((await chat(cookie, json)).status).toBe(400);
    }
  });

  it("streams a typed error event when the provider fails", async () => {
    const { cookie } = await setup();
    stubProvider('{"error":{"message":"Rate limit reached"}}', 429);
    const evs = await events(await chat(cookie, HI));
    expect(evs.map((e) => e.event)).toEqual(["meta", "error"]);
    expect(evs[1].data).toMatchObject({ kind: "rate_limit" });
    expect(JSON.stringify(evs)).not.toContain(KEY);
  });

  it("cancels the upstream request when the client disconnects mid-stream", async () => {
    const { cookie } = await setup();
    let upstream: AbortSignal | undefined;
    const enc = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        upstream = init?.signal ?? undefined;
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "first" } }] })}\n\n`));
            init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
          },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }),
    );
    const ac = new AbortController();
    const res = await chat(cookie, HI, ac.signal);
    const reader = decodeSse(res.body as ReadableStream<Uint8Array>);
    const seen: SseMessage[] = [];
    for await (const m of reader) {
      seen.push(m);
      if (m.event === "delta") break;
    }
    ac.abort();
    await vi.waitFor(() => expect(upstream?.aborted).toBe(true));
    expect(seen.map((m) => m.event)).toEqual(["meta", "delta"]);
  });

  it("saves both sides of the turn and sends the stored history next time (S11)", async () => {
    const { cookie } = await setup();
    const fetchMock = stubProvider();
    const first = await events(await chat(cookie, { content: "Name three primes" }));
    const { conversationId } = first[0].data as { conversationId: string };

    fetchMock.mockImplementation(
      async () => new Response(openAIWire.reply(["7"]), { headers: { "content-type": "text/event-stream" } }),
    );
    await events(await chat(cookie, { conversationId, content: "And one more?" }));
    const sent = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(sent.messages.slice(1)).toEqual([
      { role: "user", content: "Name three primes" },
      { role: "assistant", content: "Hello" },
      { role: "user", content: "And one more?" },
    ]);

    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(detail.title).toBe("Name three primes");
    expect(detail.messages.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([
      ["user", "Name three primes"],
      ["assistant", "Hello"],
      ["user", "And one more?"],
      ["assistant", "7"],
    ]);
    expect(detail.messages[1]).toMatchObject({ partial: false, modelId: "llama-x", providerKind: "groq" });
  });

  it("regenerate replaces the last reply rather than adding a user message (S11)", async () => {
    const { cookie } = await setup();
    const fetchMock = stubProvider();
    const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
    fetchMock.mockImplementation(
      async () => new Response(openAIWire.reply(["Again"]), { headers: { "content-type": "text/event-stream" } }),
    );
    await events(await chat(cookie, { conversationId, regenerate: true }));
    const sent = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(sent.messages.slice(1)).toEqual([{ role: "user", content: "Hi" }]);
    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(detail.messages.map((m: { content: string }) => m.content)).toEqual(["Hi", "Again"]);
  });

  it("keeps a stopped reply, marked partial (S11)", async () => {
    const { cookie } = await setup();
    const enc = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "half a" } }] })}\n\n`));
            init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
          },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }),
    );
    const ac = new AbortController();
    const res = await chat(cookie, HI, ac.signal);
    let conversationId = "";
    for await (const m of decodeSse(res.body as ReadableStream<Uint8Array>)) {
      if (m.event === "meta") conversationId = JSON.parse(m.data).conversationId;
      if (m.event === "delta") break;
    }
    ac.abort();
    await vi.waitFor(async () => {
      const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
      expect(detail.messages.at(-1)).toMatchObject({ role: "assistant", content: "half a", partial: true });
    });
  });

  it("saves no empty reply when the provider fails, so the turn can be retried (S11)", async () => {
    const { cookie } = await setup();
    stubProvider('{"error":{"message":"Rate limit reached"}}', 429);
    const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(detail.messages.map((m: { role: string }) => m.role)).toEqual(["user"]);
  });

  it("never continues another user's conversation (IDOR, S11)", async () => {
    const { cookie } = await setup();
    const fetchMock = stubProvider();
    const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
    const bob = (await signUp(env, "bob@example.com")).cookie;
    const bobConn = await call(env, "/api/connections", {
      method: "POST",
      cookie: bob,
      json: { kind: "groq", label: "Bob", apiKey: KEY },
    });
    const bobId = (await bobConn.json()).id as string;
    for (const json of [
      { conversationId, content: "leak?", connectionId: bobId, model: "m" },
      { conversationId, regenerate: true, connectionId: bobId, model: "m" },
    ]) {
      expect((await chat(bob, json)).status).toBe(404);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(detail.messages).toHaveLength(2);
  });

  it("keeps the Worker alive until the reply is saved, registered before streaming starts (BUG-016)", async () => {
    const { cookie } = await setup();
    stubProvider();
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} };
    const res = await call(env, "/api/chat", {
      method: "POST",
      cookie,
      json: HI,
      ctx: ctx as unknown as ExecutionContext,
    });
    // The runtime may stop the invocation once the client goes, so the promise must exist up front.
    expect(pending).toHaveLength(1);
    const { conversationId } = (await events(res))[0].data as { conversationId: string };
    await Promise.all(pending);
    const detail = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(detail.messages).toHaveLength(2);
  });
});

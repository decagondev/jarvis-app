import type { ExecutionContext } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { voiceGuidance } from "../../../shared/assistant/voice-style";
import { decodeSse, type SseMessage } from "../../../shared/streaming/sse";
import { TOOL_IDS } from "../../../shared/tools/ids";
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
    // No reply, no new title (S45): the first message's stays.
    const { conversationId } = evs[0].data as { conversationId: string };
    expect((await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json()).title).toBe("Hi");
    const other = await events(await chat(cookie, { content: "hello" }));
    const id = (other[0].data as { conversationId: string }).conversationId;
    expect((await (await call(env, `/api/conversations/${id}`, { cookie })).json()).title).toBe("hello");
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

  it("titles a new conversation from its first exchange, once, and never over a rename (S45)", async () => {
    const { cookie } = await setup();
    const fetchMock = stubProvider();
    const first = await events(await chat(cookie, { content: "Could you please list three primes for me?" }));
    const { conversationId } = first[0].data as { conversationId: string };
    const title = async () =>
      (await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json()).title;
    expect(await title()).toBe("List three primes for me");

    fetchMock.mockImplementation(
      async () => new Response(openAIWire.reply(["7"]), { headers: { "content-type": "text/event-stream" } }),
    );
    await events(await chat(cookie, { conversationId, content: "Now explain quantum gravity" }));
    expect(await title()).toBe("List three primes for me");

    // A renamed conversation keeps its name, even when its first reply is regenerated.
    await call(env, `/api/conversations/${conversationId}`, { method: "PATCH", cookie, json: { title: "Mine" } });
    const second = await events(await chat(cookie, { content: "hello there friend" }));
    const other = (second[0].data as { conversationId: string }).conversationId;
    await call(env, `/api/conversations/${other}`, { method: "PATCH", cookie, json: { title: "Named" } });
    await events(await chat(cookie, { conversationId: other, regenerate: true }));
    expect(await title()).toBe("Mine");
    expect((await (await call(env, `/api/conversations/${other}`, { cookie })).json()).title).toBe("Named");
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

  describe("message actions (S46)", () => {
    const say = (fetchMock: ReturnType<typeof stubProvider>, text: string) =>
      fetchMock.mockImplementation(
        async () => new Response(openAIWire.reply([text]), { headers: { "content-type": "text/event-stream" } }),
      );
    const detail = async (cookie: string, id: string) =>
      (await call(env, `/api/conversations/${id}`, { cookie })).json();
    const usage = async (cookie: string): Promise<string[]> =>
      (await (await call(env, "/api/usage/export?days=7", { cookie })).text()).trimEnd().split("\r\n");

    it("keeps the replaced reply as a version, with the model each version came from", async () => {
      const { cookie } = await setup();
      const fetchMock = stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      say(fetchMock, "Second");
      const evs = await events(await chat(cookie, { conversationId, regenerate: true, model: "llama-y" }));
      expect((evs[0].data as { model: string }).model).toBe("llama-y");
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).model).toBe("llama-y");
      say(fetchMock, "Third");
      await events(await chat(cookie, { conversationId, regenerate: true }));
      const d = await detail(cookie, conversationId);
      expect(d.messages.map((m: { content: string }) => m.content)).toEqual(["Hi", "Third"]);
      expect(d.messages[0].versions).toBeUndefined();
      expect(d.messages[1].versions.map((v: { content: string; modelId: string }) => [v.content, v.modelId])).toEqual([
        ["Hello", "llama-x"],
        ["Second", "llama-y"],
        ["Third", "llama-x"],
      ]);
      const rows = await usage(cookie);
      expect(rows.slice(1).map((r) => r.split(",").at(-1))).toEqual(["regenerate", "regenerate", "send"]);
      expect(rows.some((r) => r.includes(",llama-y,") && r.endsWith(",regenerate"))).toBe(true);
    });

    it("regenerates an earlier reply, dropping the turns after it", async () => {
      const { cookie } = await setup();
      const fetchMock = stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      say(fetchMock, "Later reply");
      await events(await chat(cookie, { conversationId, content: "And then?" }));
      const first = (await detail(cookie, conversationId)).messages[1];
      say(fetchMock, "Better");
      await events(await chat(cookie, { conversationId, regenerate: true, replyId: first.id }));
      const sent = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
      expect(sent.messages.slice(1)).toEqual([{ role: "user", content: "Hi" }]);
      const d = await detail(cookie, conversationId);
      expect(d.messages.map((m: { content: string }) => m.content)).toEqual(["Hi", "Better"]);
      expect(d.messages[1].versions.map((v: { content: string }) => v.content)).toEqual(["Hello", "Better"]);
    });

    it("refuses a reply that isn't in the conversation, and a reply id without regenerate", async () => {
      const { cookie } = await setup();
      stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      const user = (await detail(cookie, conversationId)).messages[0];
      for (const replyId of ["nope", user.id]) {
        const res = await chat(cookie, { conversationId, regenerate: true, replyId });
        expect(res.status).toBe(404);
      }
      expect((await chat(cookie, { conversationId, content: "x", replyId: user.id })).status).toBe(400);
      expect((await detail(cookie, conversationId)).messages).toHaveLength(2);
    });

    it("edits a message, replacing it and everything after it", async () => {
      const { cookie } = await setup();
      const fetchMock = stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      say(fetchMock, "Later reply");
      await events(await chat(cookie, { conversationId, content: "And then?" }));
      say(fetchMock, "Regenerated");
      await events(await chat(cookie, { conversationId, regenerate: true }));
      const first = (await detail(cookie, conversationId)).messages[0];
      say(fetchMock, "Edited answer");
      await events(await chat(cookie, { conversationId, editOf: first.id, content: "Hello instead" }));
      expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body)).messages.slice(1)).toEqual([
        { role: "user", content: "Hello instead" },
      ]);
      const d = await detail(cookie, conversationId);
      expect(d.messages.map((m: { content: string }) => m.content)).toEqual(["Hello instead", "Edited answer"]);
      expect(d.messages[1].versions).toBeUndefined();
      // Nothing of the old turns is left, versions included.
      const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?")
        .bind(conversationId)
        .first();
      expect(left).toMatchObject({ n: 2 });
      expect((await usage(cookie))[1].endsWith(",edit")).toBe(true);
    });

    it("refuses to edit a reply, an unknown message, or without the new text", async () => {
      const { cookie } = await setup();
      stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      const reply = (await detail(cookie, conversationId)).messages[1];
      expect((await chat(cookie, { conversationId, editOf: reply.id, content: "x" })).status).toBe(404);
      expect((await chat(cookie, { conversationId, editOf: "nope", content: "x" })).status).toBe(404);
      expect((await chat(cookie, { conversationId, editOf: reply.id, regenerate: true })).status).toBe(400);
      expect((await chat(cookie, { editOf: reply.id, content: "x" })).status).toBe(400);
      expect((await detail(cookie, conversationId)).messages).toHaveLength(2);
    });

    it("never edits or regenerates in another user's conversation (IDOR)", async () => {
      const { cookie } = await setup();
      stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      const [user, reply] = (await detail(cookie, conversationId)).messages;
      const bob = (await signUp(env, "bob@example.com")).cookie;
      expect((await chat(bob, { conversationId, editOf: user.id, content: "x" })).status).toBeGreaterThanOrEqual(400);
      expect((await chat(bob, { conversationId, regenerate: true, replyId: reply.id })).status).toBeGreaterThanOrEqual(
        400,
      );
      expect((await detail(cookie, conversationId)).messages.map((m: { content: string }) => m.content)).toEqual([
        "Hi",
        "Hello",
      ]);
    });

    it("regenerates with another of the user's assistants, keeping the conversation's own", async () => {
      const { cookie } = await setup();
      const fetchMock = stubProvider();
      const { conversationId } = (await events(await chat(cookie, HI)))[0].data as { conversationId: string };
      const created = await call(env, "/api/assistants", {
        method: "POST",
        cookie,
        json: { name: "Pirate", systemPrompt: "Talk like a pirate, arr." },
      });
      const pirate = (await created.json()).id as string;
      say(fetchMock, "Ahoy");
      await events(await chat(cookie, { conversationId, regenerate: true, assistantId: pirate }));
      const system = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages[0].content as string;
      expect(system).toContain("Talk like a pirate, arr.");
      const d = await detail(cookie, conversationId);
      expect(d.assistantId).not.toBe(pirate);
      // A plain message still uses the conversation's assistant, and another user's assistant is refused.
      await events(await chat(cookie, { conversationId, content: "Again", assistantId: pirate }));
      expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).messages[0].content).not.toContain("pirate");
      const bob = (await signUp(env, "bob@example.com")).cookie;
      const theirs = await call(env, "/api/assistants", {
        method: "POST",
        cookie: bob,
        json: { name: "Bob's", systemPrompt: "x" },
      });
      const res = await chat(cookie, { conversationId, regenerate: true, assistantId: (await theirs.json()).id });
      expect(res.status).toBe(404);
    });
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

describe("tools in a chat turn (S23)", () => {
  /** A provider that asks for a tool on the first request and answers on the second. */
  function toolProvider(name: string, args: string) {
    const bodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      const sse = bodies.length === 1 ? openAIWire.toolCall("call_1", name, args) : openAIWire.reply(["It's ", "42."]);
      return new Response(sse, { headers: { "content-type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    return bodies;
  }

  it("runs the tool between rounds, streams a tool event and saves it with the reply", async () => {
    const { cookie } = await setup();
    const bodies = toolProvider("calculate", '{"expression":"6*7"}');
    const evs = await events(await chat(cookie, { content: "6 times 7?", timeZone: "Europe/Paris" }));
    expect(evs.map((e) => e.event)).toEqual(["meta", "tool", "delta", "delta", "usage", "done"]);
    expect(evs[1].data).toEqual({
      id: "call_1",
      name: "calculate",
      runs: "server",
      ok: true,
      args: { expression: "6*7" },
      summary: "6*7 = 42",
    });
    // Every tool but web search, which this test server has no key for (S25).
    expect(bodies[0].tools).toHaveLength(TOOL_IDS.length - 1);
    expect((bodies[1].messages as { role: string; content: unknown }[]).at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: "42",
    });

    const conversationId = (evs[0].data as { conversationId: string }).conversationId;
    const saved = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(saved.messages.at(-1)).toMatchObject({ role: "assistant", content: "It's 42.", tools: [evs[1].data] });
  });

  it("saves a reply that only used a tool, so the timer shows after a reload", async () => {
    const { cookie } = await setup();
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const sse = n++ === 0 ? openAIWire.toolCall("call_t", "set_timer", '{"seconds":60}') : openAIWire.reply([]);
        return new Response(sse, { headers: { "content-type": "text/event-stream" } });
      }),
    );
    const evs = await events(await chat(cookie, { content: "One minute timer" }));
    const conversationId = (evs[0].data as { conversationId: string }).conversationId;
    const saved = await (await call(env, `/api/conversations/${conversationId}`, { cookie })).json();
    expect(saved.messages.at(-1)).toMatchObject({
      role: "assistant",
      content: "",
      tools: [{ name: "set_timer", ok: true }],
    });
  });

  it("uses the page's time zone for the date and time tool, and UTC for an unknown one", async () => {
    const { cookie } = await setup();
    for (const [zone, expected] of [
      ["Asia/Tokyo", "(Asia/Tokyo)"],
      ["Not/AZone", "(UTC)"],
    ]) {
      const bodies = toolProvider("get_current_time", "{}");
      await events(await chat(cookie, { content: "What time is it?", timeZone: zone }));
      const result = (bodies[1].messages as { role: string; content: string }[]).at(-1);
      expect(result?.content.endsWith(expected)).toBe(true);
    }
  });

  it("offers only the active assistant's allowed tools", async () => {
    const { cookie } = await setup();
    const res = await call(env, "/api/assistants", {
      method: "POST",
      cookie,
      json: { name: "Maths", systemPrompt: "Only maths.", tools: ["calculate"] },
    });
    const maths = await res.json();
    await call(env, "/api/settings", { method: "PUT", cookie, json: { assistantId: maths.id } });
    // Asking for a tool it wasn't offered gets an error back, never a run.
    const bodies = toolProvider("set_timer", '{"seconds":60}');
    const evs = await events(await chat(cookie, HI));
    expect((bodies[0].tools as { function: { name: string } }[]).map((t) => t.function.name)).toEqual(["calculate"]);
    expect(evs.find((e) => e.event === "tool")?.data).toMatchObject({ name: "set_timer", ok: false });

    await call(env, `/api/assistants/${maths.id}`, { method: "PATCH", cookie, json: { tools: [] } });
    const none = toolProvider("calculate", "{}");
    await events(await chat(cookie, HI));
    expect("tools" in none[0]).toBe(false);
  });

  it("offers no tools to a model known not to take them", async () => {
    const { cookie, id } = await setup();
    env.DB.exec(
      `INSERT INTO models (connection_id, model_id, label, supports_tools, fetched_at) VALUES ('${id}', 'llama-x', 'llama-x', 0, 0)`,
    );
    const bodies = toolProvider("calculate", "{}");
    await events(await chat(cookie, HI));
    expect("tools" in bodies[0]).toBe(false);
  });
});

describe("S27 resilience: fallbacks and rate limits", () => {
  async function withFallback(cookie: string) {
    const res = await call(env, "/api/connections", {
      method: "POST",
      cookie,
      json: { kind: "openai", label: "Backup", apiKey: KEY },
    });
    const backupId = (await res.json()).id as string;
    const created = await call(env, "/api/assistants", {
      method: "POST",
      cookie,
      json: { name: "Steady", systemPrompt: "Be brief.", fallbacks: [{ connectionId: backupId, model: "gpt-x" }] },
    });
    expect(created.status).toBe(201);
    const steady = await created.json();
    expect(steady.fallbacks).toEqual([{ connectionId: backupId, model: "gpt-x" }]);
    await call(env, "/api/settings", { method: "PUT", cookie, json: { assistantId: steady.id } });
    return backupId;
  }

  it("answers from the fallback when the primary is rate limited, and says so", async () => {
    const { cookie } = await setup();
    const backupId = await withFallback(cookie);
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        if (String(url).includes("groq"))
          return new Response(JSON.stringify({ error: { message: "slow down" } }), { status: 429 });
        return new Response(openAIWire.reply(["Back", "up"]), { headers: { "content-type": "text/event-stream" } });
      }),
    );
    const evs = await events(await chat(cookie, HI));
    expect(evs.map((e) => e.event)).toEqual(["meta", "fallback", "delta", "delta", "usage", "done"]);
    expect(evs[1].data).toEqual({
      from: { connectionLabel: "Fast", model: "llama-x" },
      to: { connectionId: backupId, connectionLabel: "Backup", providerKind: "openai", model: "gpt-x" },
      reason: "rate_limit",
    });
    expect(urls).toHaveLength(2);
    const conversationId = (evs[0].data as { conversationId: string }).conversationId;
    const saved = await env.DB.prepare(
      "SELECT provider_kind, model_id, content FROM messages WHERE conversation_id = ? AND role = 'assistant'",
    )
      .bind(conversationId)
      .first();
    expect(saved).toEqual({ provider_kind: "openai", model_id: "gpt-x", content: "Backup" });
    const usage = await env.DB.prepare(
      "SELECT provider, model, connection_id FROM usage_events WHERE kind = 'chat'",
    ).first();
    expect(usage).toEqual({ provider: "openai", model: "gpt-x", connection_id: backupId });
  });

  it("does not fall back when the primary refuses the request itself", async () => {
    const { cookie } = await setup();
    await withFallback(cookie);
    const fetchMock = stubProvider(JSON.stringify({ error: { message: "bad key" } }), 401);
    const evs = await events(await chat(cookie, HI));
    expect(evs.some((e) => e.event === "fallback")).toBe(false);
    expect(evs.find((e) => e.event === "error")?.data).toMatchObject({ kind: "auth" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a fallback that is not the caller's own chat connection", async () => {
    const { cookie } = await setup();
    const { cookie: bob } = await signUp(env, "bob@example.com");
    const theirs = await call(env, "/api/connections", {
      method: "POST",
      cookie: bob,
      json: { kind: "openai", label: "Bob's", apiKey: KEY },
    });
    const bobId = (await theirs.json()).id as string;
    const local = await call(env, "/api/connections", {
      method: "POST",
      cookie,
      json: { kind: "ollama", label: "My Mac", baseUrl: "http://localhost:11434/v1/", transport: "browser" },
    });
    const browserId = (await local.json()).id as string;
    for (const connectionId of [bobId, "missing", browserId]) {
      const res = await call(env, "/api/assistants", {
        method: "POST",
        cookie,
        json: { name: "Sneaky", systemPrompt: "x", fallbacks: [{ connectionId, model: "gpt-x" }] },
      });
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).toContain("fallbacks");
    }
  });

  it("skips a fallback whose connection was deleted, without breaking the turn", async () => {
    const { cookie } = await setup();
    const backupId = await withFallback(cookie);
    await call(env, `/api/connections/${backupId}`, { method: "DELETE", cookie });
    stubProvider();
    const evs = await events(await chat(cookie, HI));
    expect(evs.map((e) => e.event)).toEqual(["meta", "delta", "delta", "usage", "done"]);
  });

  async function userId(email: string) {
    const row = await env.DB.prepare("SELECT id FROM user WHERE email = ?").bind(email).first<{ id: string }>();
    return row?.id as string;
  }

  /** Fills the user's chat bucket for this minute and the next, so the test can't straddle a window edge. */
  async function exhaust(id: string, bucket = "chat", count = 30) {
    const start = Date.now() - (Date.now() % 60_000);
    for (const w of [start, start + 60_000])
      env.DB.exec(
        `INSERT INTO rate_limits (user_id, bucket, window_start, count) VALUES ('${id}', '${bucket}', ${w}, ${count})`,
      );
  }

  it("answers 429 with Retry-After once the user passes the chat limit, per user", async () => {
    const { cookie } = await setup();
    const fetchMock = stubProvider();
    await exhaust(await userId("ada@example.com"));
    const res = await chat(cookie, HI);
    expect(res.status).toBe(429);
    const retry = Number(res.headers.get("retry-after"));
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(120);
    expect(await res.json()).toMatchObject({ error: "rate_limited", retryAfter: retry });
    expect(fetchMock).not.toHaveBeenCalled();
    // Browser-direct turns count against the same bucket.
    const turns = await call(env, "/api/conversations/turns", { method: "POST", cookie, json: {} });
    expect(turns.status).toBe(429);

    // Someone else is unaffected.
    const { cookie: bob } = await signUp(env, "bob@example.com");
    const theirs = await chat(bob, HI);
    expect(theirs.status).not.toBe(429);
  });

  it("counts requests and allows the last one under the limit", async () => {
    const { cookie } = await setup();
    stubProvider();
    await exhaust(await userId("ada@example.com"), "chat", 28);
    expect((await chat(cookie, HI)).status).toBe(200);
    const row = await env.DB.prepare("SELECT MAX(count) AS c FROM rate_limits WHERE bucket = 'chat'").first<{
      c: number;
    }>();
    expect(row?.c).toBe(29);
  });

  it("limits the web routes too", async () => {
    const { cookie } = await setup();
    await exhaust(await userId("ada@example.com"), "web", 60);
    const res = await call(env, "/api/web/weather", { method: "POST", cookie, json: { place: "Paris" } });
    expect(res.status).toBe(429);
  });
});

describe("replies written for the ear (S40)", () => {
  /** Records every request body; asks for a tool first when `tool` is set, and fails the primary when `fail`. */
  function recorder(opts: { tool?: boolean; fail?: boolean } = {}) {
    const bodies: { url: string; body: { messages: { role: string; content: string }[] } }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        bodies.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        if (opts.fail && String(url).includes("groq"))
          return new Response(JSON.stringify({ error: { message: "slow down" } }), { status: 429 });
        const first = bodies.filter((b) => !b.url.includes("groq") || !opts.fail).length === 1;
        const sse =
          opts.tool && first
            ? openAIWire.toolCall("call_1", "calculate", '{"expression":"6*7"}')
            : openAIWire.reply(["Ok"]);
        return new Response(sse, { headers: { "content-type": "text/event-stream" } });
      }),
    );
    return bodies;
  }
  const systemOf = (b: { body: { messages: { role: string; content: string }[] } }) =>
    b.body.messages.find((m) => m.role === "system")?.content ?? "";

  async function assistant(cookie: string, json: Record<string, unknown>) {
    const res = await call(env, "/api/assistants", { method: "POST", cookie, json });
    expect(res.status).toBe(201);
    const a = await res.json();
    await call(env, "/api/settings", { method: "PUT", cookie, json: { assistantId: a.id } });
    return a as { id: string; voiceStyle: string };
  }

  it("adds the voice guidance after the persona when the reply will be spoken", async () => {
    const { cookie } = await setup();
    const a = await assistant(cookie, { name: "Ada", systemPrompt: "You are Ada." });
    expect(a.voiceStyle).toBe("conversational");
    const bodies = recorder();
    await events(await chat(cookie, { content: "Hi", spoken: true }));
    const system = systemOf(bodies[0]);
    expect(system.startsWith("You are Ada.\n\n")).toBe(true);
    expect(system).toContain(voiceGuidance("conversational"));
  });

  it("leaves a typed turn's instructions unchanged", async () => {
    const { cookie } = await setup();
    await assistant(cookie, { name: "Ada", systemPrompt: "You are Ada." });
    const bodies = recorder();
    await events(await chat(cookie, { content: "Hi" }));
    await events(await chat(cookie, { content: "Hi", spoken: false }));
    for (const b of bodies) expect(systemOf(b)).not.toContain("spoken aloud");
  });

  it("follows the assistant's voice style: brief asks for fewer sentences, off adds nothing", async () => {
    const { cookie } = await setup();
    const brief = await assistant(cookie, { name: "Brief", systemPrompt: "P", voiceStyle: "brief" });
    let bodies = recorder();
    await events(await chat(cookie, { content: "Hi", spoken: true }));
    expect(systemOf(bodies[0])).toContain(voiceGuidance("brief"));

    const patched = await call(env, `/api/assistants/${brief.id}`, {
      method: "PATCH",
      cookie,
      json: { voiceStyle: "off" },
    });
    expect((await patched.json()).voiceStyle).toBe("off");
    bodies = recorder();
    await events(await chat(cookie, { content: "Hi", spoken: true }));
    expect(systemOf(bodies[0])).not.toContain("spoken aloud");
  });

  it("refuses an unknown voice style", async () => {
    const { cookie } = await setup();
    const res = await call(env, "/api/assistants", {
      method: "POST",
      cookie,
      json: { name: "X", systemPrompt: "P", voiceStyle: "shouty" },
    });
    expect(res.status).toBe(400);
  });

  it("keeps the guidance through tool rounds", async () => {
    const { cookie } = await setup();
    const bodies = recorder({ tool: true });
    const evs = await events(await chat(cookie, { content: "6 times 7?", spoken: true }));
    expect(evs.map((e) => e.event)).toContain("tool");
    expect(bodies).toHaveLength(2);
    for (const b of bodies) expect(systemOf(b)).toContain(voiceGuidance("conversational"));
  });

  it("keeps the guidance when a fallback answers", async () => {
    const { cookie } = await setup();
    const backup = await call(env, "/api/connections", {
      method: "POST",
      cookie,
      json: { kind: "openai", label: "Backup", apiKey: KEY },
    });
    const backupId = (await backup.json()).id as string;
    await assistant(cookie, {
      name: "Steady",
      systemPrompt: "Be steady.",
      fallbacks: [{ connectionId: backupId, model: "gpt-x" }],
    });
    const bodies = recorder({ fail: true });
    const evs = await events(await chat(cookie, { content: "Hi", spoken: true }));
    expect(evs.map((e) => e.event)).toContain("fallback");
    const answered = bodies.find((b) => b.url.includes("openai.com"));
    expect(answered && systemOf(answered).startsWith("Be steady.\n\n")).toBe(true);
    expect(answered && systemOf(answered)).toContain(voiceGuidance("conversational"));
  });

  it("gives a browser-direct spoken turn the same instructions, and a typed one none", async () => {
    const { cookie } = await setup();
    await assistant(cookie, { name: "Ada", systemPrompt: "You are Ada." });
    const turn = (json: unknown) => call(env, "/api/conversations/turns", { method: "POST", cookie, json });
    const spoken = await (await turn({ content: "Hi", spoken: true })).json();
    expect(spoken.persona.system).toBe(`You are Ada.\n\n${voiceGuidance("conversational")}`);
    const typed = await (await turn({ content: "Hi again", conversationId: spoken.conversation.id })).json();
    expect(typed.persona.system).toBe("You are Ada.");
  });
});

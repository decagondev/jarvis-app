import { describe, expect, it, vi } from "vitest";
import type { ChatStreamEvent } from "../../shared/validators/chat";
import type { ConnectionView } from "../../shared/validators/connections";
import { streamBrowserChat } from "./browser-chat";
import { ChatStartFailure } from "./chat-client";

const OLLAMA: ConnectionView = {
  id: "c1",
  kind: "ollama",
  label: "My Mac",
  baseUrl: "http://localhost:11434/v1",
  transport: "browser",
  keyHint: null,
  headerNames: [],
  createdAt: 1,
  updatedAt: 1,
};
const target = { connection: OLLAMA, model: "llama3.2" };
const enc = new TextEncoder();
const frame = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
const sse = (words: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const w of words) c.enqueue(frame({ choices: [{ delta: { content: w } }] }));
      c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "stop" }] }));
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });

type Call = { url: string; init?: RequestInit };
function fakeFetch(provider: (init?: RequestInit) => Response | Promise<Response>, prepareStatus = 200) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/conversations/turns") {
      if (prepareStatus !== 200)
        return Response.json({ error: "not_found", message: "Gone." }, { status: prepareStatus });
      return Response.json({
        conversation: { id: "conv1", title: "Hi", createdAt: 1, updatedAt: 1 },
        history: [
          { role: "user", content: "Earlier" },
          { role: "assistant", content: "Before" },
          { role: "user", content: "Hi" },
        ],
      });
    }
    if (url.startsWith("/api/conversations/conv1/messages")) return Response.json({}, { status: 201 });
    return provider(init);
  });
  return { fn, calls };
}

async function collect(gen: AsyncGenerator<ChatStreamEvent>) {
  const out: ChatStreamEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("browser-direct chat turns (S12)", () => {
  it("records the turn, calls the local model with the stored history and no key, then saves the reply", async () => {
    const { fn, calls } = fakeFetch(
      () => new Response(sse(["Hel", "lo"]), { headers: { "content-type": "text/event-stream" } }),
    );
    const events = await collect(streamBrowserChat({ content: "Hi" }, new AbortController().signal, target, fn));
    expect(events.map((e) => e.event)).toEqual(["meta", "delta", "delta", "done"]);
    expect(events[0].data).toMatchObject({ conversationId: "conv1", providerKind: "ollama", model: "llama3.2" });

    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ content: "Hi" });
    const provider = calls[1];
    expect(provider.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(new Headers(provider.init?.headers).has("authorization")).toBe(false);
    const sent = JSON.parse(String(provider.init?.body));
    expect(sent.model).toBe("llama3.2");
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages.slice(1)).toEqual([
      { role: "user", content: "Earlier" },
      { role: "assistant", content: "Before" },
      { role: "user", content: "Hi" },
    ]);

    const saved = calls[2];
    expect(saved.url).toBe("/api/conversations/conv1/messages");
    expect(saved.init?.keepalive).toBe(true);
    expect(JSON.parse(String(saved.init?.body))).toMatchObject({
      content: "Hello",
      partial: false,
      providerKind: "ollama",
      modelId: "llama3.2",
    });
  });

  it("saves a stopped reply as partial", async () => {
    const ac = new AbortController();
    const { fn, calls } = fakeFetch((init) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(frame({ choices: [{ delta: { content: "half" } }] }));
          init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    });
    const events: ChatStreamEvent[] = [];
    for await (const e of streamBrowserChat({ conversationId: "conv1", content: "Hi" }, ac.signal, target, fn)) {
      events.push(e);
      if (e.event === "delta") ac.abort();
    }
    expect(events.at(-1)).toMatchObject({ event: "done", data: { finishReason: "aborted" } });
    const saved = calls.find((c) => c.url.endsWith("/messages"));
    expect(JSON.parse(String(saved?.init?.body))).toMatchObject({ content: "half", partial: true });
  });

  it("explains how to let the browser reach Ollama, and saves nothing, when the call fails", async () => {
    const { fn, calls } = fakeFetch(() => {
      throw new TypeError("Failed to fetch");
    });
    const events = await collect(streamBrowserChat({ content: "Hi" }, new AbortController().signal, target, fn));
    expect(events.map((e) => e.event)).toEqual(["meta", "error"]);
    expect(events[1].data).toMatchObject({ kind: "network", hint: expect.stringContaining("OLLAMA_ORIGINS=") });
    expect(calls.some((c) => c.url.endsWith("/messages"))).toBe(false);
  });

  it("refuses before calling the model when the conversation is gone", async () => {
    const { fn, calls } = fakeFetch(() => new Response(sse(["x"])), 404);
    await expect(
      collect(streamBrowserChat({ conversationId: "gone", content: "Hi" }, new AbortController().signal, target, fn)),
    ).rejects.toBeInstanceOf(ChatStartFailure);
    expect(calls).toHaveLength(1);
  });
});

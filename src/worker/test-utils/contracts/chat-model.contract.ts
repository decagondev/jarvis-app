// Shared contract for every ChatModel adapter (Liskov, RISK-06): event order, abort, error mapping and
// usage, against a fake provider that streams a recorded response for the adapter's wire format.
import { expect, it } from "vitest";
import type { ChatEvent, ChatModel, ChatRequest } from "../../../shared/ports/chat";
import type { FetchLike } from "../../adapters/http/test-request";

export type WireFormat = {
  /** SSE body for a reply streaming `parts`, reporting usage 7 in / 2 out. */
  reply(parts: string[]): string;
  /** HTTP status + body the provider sends for a given failure. */
  failure(kind: "auth" | "rate_limit" | "context_length" | "upstream"): { status: number; body: string };
};

const REQ: ChatRequest = {
  model: "m",
  system: "Be brief.",
  messages: [{ role: "user", content: "Hi" }],
  maxTokens: 64,
};

async function collect(it: AsyncIterable<ChatEvent>) {
  const out: ChatEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

/** A provider whose stream is fed by the test, so abort can happen mid-stream. */
function controllableProvider(first: string) {
  let push!: (s: string) => void;
  let upstreamSignal: AbortSignal | undefined;
  const fetchImpl: FetchLike = async (_url, init) => {
    upstreamSignal = init?.signal ?? undefined;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(first));
        push = (s) => c.enqueue(enc.encode(s));
        init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  return { fetchImpl, push: (s: string) => push(s), upstream: () => upstreamSignal };
}

export function chatModelContract(opts: { make: (fetch: FetchLike) => ChatModel; wire: WireFormat }) {
  const sse =
    (body: string, status = 200): FetchLike =>
    async () =>
      new Response(body, {
        status,
        headers: { "content-type": status === 200 ? "text/event-stream" : "application/json" },
      });

  it("streams deltas in order, then usage, then exactly one done", async () => {
    const events = await collect(
      opts.make(sse(opts.wire.reply(["Hel", "lo", "!"]))).stream(REQ, new AbortController().signal),
    );
    expect(events).toEqual([
      { type: "delta", text: "Hel" },
      { type: "delta", text: "lo" },
      { type: "delta", text: "!" },
      { type: "usage", inputTokens: 7, outputTokens: 2 },
      { type: "done", finishReason: "stop" },
    ]);
  });

  it("sends the model, the system prompt and the messages, streaming, without following redirects", async () => {
    let sent: { url: string; init?: RequestInit } | undefined;
    const fetchImpl: FetchLike = async (url, init) => {
      sent = { url, init };
      return new Response(opts.wire.reply(["x"]), { headers: { "content-type": "text/event-stream" } });
    };
    await collect(opts.make(fetchImpl).stream(REQ, new AbortController().signal));
    const body = JSON.parse(String(sent?.init?.body));
    expect(body.model).toBe("m");
    expect(body.stream).toBe(true);
    expect(JSON.stringify(body)).toContain("Be brief.");
    expect(JSON.stringify(body)).toContain("Hi");
    expect(sent?.init?.redirect).toBe("manual");
  });

  it.each(["auth", "rate_limit", "context_length", "upstream"] as const)(
    "maps a %s failure to a typed error",
    async (kind) => {
      const f = opts.wire.failure(kind);
      const events = await collect(opts.make(sse(f.body, f.status)).stream(REQ, new AbortController().signal));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: "error", error: { kind } });
    },
  );

  it("maps an unreachable provider to a network error", async () => {
    const events = await collect(
      opts.make(async () => Promise.reject(new TypeError("fetch failed"))).stream(REQ, new AbortController().signal),
    );
    expect(events).toEqual([{ type: "error", error: expect.objectContaining({ kind: "network" }) }]);
  });

  it("stops on abort mid-stream with done: aborted and cancels the upstream request", async () => {
    const full = opts.wire.reply(["one", "two"]);
    const cut = full.indexOf("two");
    const provider = controllableProvider(full.slice(0, full.lastIndexOf("\n\n", cut) + 2));
    const ac = new AbortController();
    const events: ChatEvent[] = [];
    for await (const e of opts.make(provider.fetchImpl).stream(REQ, ac.signal)) {
      events.push(e);
      if (e.type === "delta") ac.abort();
    }
    expect(events).toEqual([
      { type: "delta", text: "one" },
      { type: "done", finishReason: "aborted" },
    ]);
    expect(provider.upstream()?.aborted).toBe(true);
  });

  it("ends with done: aborted when aborted before the provider answers", async () => {
    const ac = new AbortController();
    ac.abort();
    const fetchImpl: FetchLike = async (_u, init) => {
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return new Response("");
    };
    expect(await collect(opts.make(fetchImpl).stream(REQ, ac.signal))).toEqual([
      { type: "done", finishReason: "aborted" },
    ]);
  });
}

/** The OpenAI chat-completions wire format (OpenAI, OpenRouter, Groq, xAI, Ollama /v1, custom). */
export const openAIWire: WireFormat = {
  reply: (parts) =>
    [
      ...parts.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p }, finish_reason: null }] })}\n\n`),
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\n`,
      "data: [DONE]\n\n",
    ].join(""),
  failure: (kind) =>
    ({
      auth: { status: 401, body: '{"error":{"message":"Incorrect API key"}}' },
      rate_limit: { status: 429, body: '{"error":{"message":"Rate limit reached"}}' },
      context_length: { status: 400, body: '{"error":{"code":"context_length_exceeded"}}' },
      upstream: { status: 503, body: "Service Unavailable" },
    })[kind],
};

/** The Anthropic Messages wire format. */
const ev = (type: string, data: Record<string, unknown>) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
export const anthropicWire: WireFormat = {
  reply: (parts) =>
    [
      ev("message_start", {
        message: { id: "msg_1", role: "assistant", usage: { input_tokens: 7, output_tokens: 1 } },
      }),
      ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
      ev("ping", {}),
      ...parts.map((p) => ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: p } })),
      ev("content_block_stop", { index: 0 }),
      ev("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } }),
      ev("message_stop", {}),
    ].join(""),
  failure: (kind) =>
    ({
      auth: {
        status: 401,
        body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
      },
      rate_limit: { status: 429, body: '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}' },
      context_length: {
        status: 400,
        body: '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}',
      },
      upstream: { status: 529, body: '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}' },
    })[kind],
};

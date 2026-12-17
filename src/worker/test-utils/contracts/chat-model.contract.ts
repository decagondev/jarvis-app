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
  /** SSE body for a response that only calls one tool (S23). */
  toolCall(id: string, name: string, args: string): string;
  /** The names of the tools a request body offers. */
  toolNames(body: Record<string, unknown>): string[];
  /** Every tool call (id, name, arguments object) and tool result (id, content) a request body replays. */
  toolTurns(body: Record<string, unknown>): {
    calls: { id: string; name: string; input: unknown }[];
    results: { id: string; content: string }[];
  };
  /** The text and images (media type, base64 data) of each user turn in a request body, in order (S44). */
  userTurns(body: Record<string, unknown>): { text: string; images: { mime: string; data: string }[] }[];
};

const TOOL_REQ: ChatRequest = {
  model: "m",
  system: "Be brief.",
  maxTokens: 64,
  tools: [
    {
      name: "calculate",
      description: "Do arithmetic",
      parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
    },
  ],
  messages: [
    { role: "user", content: "What is 6 times 7?" },
    {
      role: "assistant",
      content: "",
      toolCalls: [{ id: "call_1", name: "calculate", arguments: '{"expression":"6*7"}' }],
    },
    { role: "tool", toolCallId: "call_1", content: "42" },
  ],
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

  it("reports a tool call as one tool_call event, then done: tool_calls (S23)", async () => {
    const events = await collect(
      opts
        .make(sse(opts.wire.toolCall("call_9", "calculate", '{"expression":"2+2"}')))
        .stream(TOOL_REQ, new AbortController().signal),
    );
    const calls = events.filter((e) => e.type === "tool_call");
    expect(calls).toEqual([
      { type: "tool_call", call: { id: "call_9", name: "calculate", arguments: '{"expression":"2+2"}' } },
    ]);
    expect(events.at(-1)).toEqual({ type: "done", finishReason: "tool_calls" });
  });

  it("offers the tools and replays the tool call and its result in the provider's format (S23)", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(opts.wire.reply(["42"]), { headers: { "content-type": "text/event-stream" } });
    };
    await collect(opts.make(fetchImpl).stream(TOOL_REQ, new AbortController().signal));
    expect(opts.wire.toolNames(body)).toEqual(["calculate"]);
    expect(opts.wire.toolTurns(body)).toEqual({
      calls: [{ id: "call_1", name: "calculate", input: { expression: "6*7" } }],
      results: [{ id: "call_1", content: "42" }],
    });
  });

  it("sends a user turn's images with its text, in the provider's format (S44)", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(opts.wire.reply(["A cat."]), { headers: { "content-type": "text/event-stream" } });
    };
    const images = [
      { mime: "image/png", data: "iVBORw0KGgo=" },
      { mime: "image/jpeg", data: "/9j/4AAQ" },
    ];
    await collect(
      opts.make(fetchImpl).stream(
        {
          ...REQ,
          messages: [
            { role: "user", content: "Hi" },
            { role: "assistant", content: "Hello." },
            { role: "user", content: "What is in these?", images },
          ],
        },
        new AbortController().signal,
      ),
    );
    expect(opts.wire.userTurns(body)).toEqual([
      { text: "Hi", images: [] },
      { text: "What is in these?", images },
    ]);
  });

  it("offers no tools when the request has none", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(opts.wire.reply(["x"]), { headers: { "content-type": "text/event-stream" } });
    };
    await collect(opts.make(fetchImpl).stream(REQ, new AbortController().signal));
    expect("tools" in body).toBe(false);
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
  toolCall: (id, name, args) =>
    [
      `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: args.slice(0, 5) } }] } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
      "data: [DONE]\n\n",
    ].join(""),
  toolNames: (body) =>
    ((body.tools as { type: string; function: { name: string } }[] | undefined) ?? []).map((t) => {
      expect(t.type).toBe("function");
      return t.function.name;
    }),
  toolTurns: (body) => {
    const messages = body.messages as {
      role: string;
      content: string | null;
      tool_call_id?: string;
      tool_calls?: { id: string; function: { name: string; arguments: string } }[];
    }[];
    return {
      calls: messages.flatMap((m) =>
        (m.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments) })),
      ),
      results: messages
        .filter((m) => m.role === "tool")
        .map((m) => ({ id: m.tool_call_id ?? "", content: String(m.content) })),
    };
  },
  userTurns: (body) =>
    (
      body.messages as {
        role: string;
        content: string | { type: string; text?: string; image_url?: { url: string } }[];
      }[]
    )
      .filter((m) => m.role === "user")
      .map((m) => {
        if (typeof m.content === "string") return { text: m.content, images: [] };
        const images = m.content
          .filter((p) => p.type === "image_url")
          .map((p) => {
            const match = /^data:([^;]+);base64,(.*)$/.exec(p.image_url?.url ?? "");
            return { mime: match?.[1] ?? "", data: match?.[2] ?? "" };
          });
        return {
          text: m.content
            .filter((p) => p.type === "text")
            .map((p) => p.text)
            .join(""),
          images,
        };
      }),
};

/** The Anthropic Messages wire format. */
type AnthropicBlock = { type: string; text?: string; source?: { type: string; media_type: string; data: string } };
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
  toolCall: (id, name, args) =>
    [
      ev("message_start", {
        message: { id: "msg_2", role: "assistant", usage: { input_tokens: 9, output_tokens: 1 } },
      }),
      ev("content_block_start", { index: 0, content_block: { type: "tool_use", id, name, input: {} } }),
      ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: args.slice(0, 5) } }),
      ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: args.slice(5) } }),
      ev("content_block_stop", { index: 0 }),
      ev("message_delta", { delta: { stop_reason: "tool_use" }, usage: { output_tokens: 5 } }),
      ev("message_stop", {}),
    ].join(""),
  toolNames: (body) =>
    ((body.tools as { name: string; input_schema: unknown }[] | undefined) ?? []).map((t) => {
      expect(t.input_schema).toBeTruthy();
      return t.name;
    }),
  toolTurns: (body) => {
    type Block = { type: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: string };
    const blocks = (body.messages as { role: string; content: string | Block[] }[]).flatMap((m) =>
      typeof m.content === "string" ? [] : m.content.map((b) => ({ ...b, role: m.role })),
    );
    return {
      calls: blocks
        .filter((b) => b.type === "tool_use" && b.role === "assistant")
        .map((b) => ({ id: b.id ?? "", name: b.name ?? "", input: b.input })),
      results: blocks
        .filter((b) => b.type === "tool_result" && b.role === "user")
        .map((b) => ({ id: b.tool_use_id ?? "", content: String(b.content) })),
    };
  },
  userTurns: (body) =>
    (body.messages as { role: string; content: string | AnthropicBlock[] }[])
      .filter((m) => m.role === "user")
      .map((m) => {
        if (typeof m.content === "string") return { text: m.content, images: [] };
        const images = m.content
          .filter((b) => b.type === "image" && b.source?.type === "base64")
          .map((b) => ({ mime: b.source?.media_type ?? "", data: b.source?.data ?? "" }));
        return {
          text: m.content
            .filter((b) => b.type === "text")
            .map((b) => b.text)
            .join(""),
          images,
        };
      }),
};

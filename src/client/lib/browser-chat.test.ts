import { describe, expect, it, vi } from "vitest";
import { TOOL_IDS } from "../../shared/tools/ids";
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

    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ content: "Hi", model: "llama3.2" });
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

  it("tells the server a spoken turn will be read aloud, so the persona it returns carries the voice guidance (S40)", async () => {
    const reply = () => new Response(sse(["Ok"]), { headers: { "content-type": "text/event-stream" } });
    const spoken = fakeFetch(reply);
    await collect(streamBrowserChat({ content: "Hi", spoken: true }, new AbortController().signal, target, spoken.fn));
    expect(JSON.parse(String(spoken.calls[0].init?.body))).toEqual({ content: "Hi", spoken: true, model: "llama3.2" });
    const typed = fakeFetch(reply);
    await collect(streamBrowserChat({ content: "Hi" }, new AbortController().signal, target, typed.fn));
    expect(JSON.parse(String(typed.calls[0].init?.body))).not.toHaveProperty("spoken");
  });

  it("sends attachments to be stored, and refuses images for a model that can't see before saving anything (S44)", async () => {
    const reply = () => new Response(sse(["Ok"]), { headers: { "content-type": "text/event-stream" } });
    const attachments = [
      { kind: "image" as const, name: "a.png", mime: "image/png" as const, data: "iVBORw0KGgo=" },
      { kind: "text" as const, name: "b.md", text: "# B" },
    ];
    const seeing = fakeFetch(reply);
    await collect(
      streamBrowserChat(
        { content: "Look", attachments },
        new AbortController().signal,
        { ...target, model: "llava" },
        seeing.fn,
      ),
    );
    expect(JSON.parse(String(seeing.calls[0].init?.body))).toEqual({ content: "Look", attachments, model: "llava" });

    const blind = fakeFetch(reply);
    const error = await collect(
      streamBrowserChat(
        { content: "Look", attachments },
        new AbortController().signal,
        { ...target, model: "deepseek-r1" },
        blind.fn,
      ),
    ).catch((e) => e);
    expect(error.message).toMatch(/deepseek-r1 can't see images/);
    expect(blind.calls).toEqual([]);
    // The provider's own flag wins over the name.
    const flagged = fakeFetch(reply);
    const refused = await collect(
      streamBrowserChat(
        { content: "Look", attachments },
        new AbortController().signal,
        { ...target, model: "llava", supportsVision: false },
        flagged.fn,
      ),
    ).catch((e) => e);
    expect(refused).toBeInstanceOf(Error);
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

describe("tools in browser-direct turns (S23)", () => {
  const toolCallSse = (name: string, args: string) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(
          frame({
            choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name, arguments: args } }] } }],
          }),
        );
        c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }));
        c.enqueue(enc.encode("data: [DONE]\n\n"));
        c.close();
      },
    });

  it("runs the same tool loop in the page and saves the tool with the reply", async () => {
    let round = 0;
    const bodies: Record<string, unknown>[] = [];
    const { fn, calls } = fakeFetch((init) => {
      bodies.push(JSON.parse(String(init?.body)));
      const body =
        round++ === 0 ? toolCallSse("convert_units", '{"value":5,"from":"km","to":"mi"}') : sse(["About 3.1 miles."]);
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    });
    const events = await collect(
      streamBrowserChat({ content: "5 km in miles?" }, new AbortController().signal, target, fn),
    );
    expect(events.map((e) => e.event)).toEqual(["meta", "tool", "delta", "done"]);
    expect(events[1].data).toMatchObject({ name: "convert_units", ok: true, summary: "5 km = 3.10685596119 mi" });
    expect((bodies[0].tools as unknown[]).length).toBe(TOOL_IDS.length);
    const saved = JSON.parse(String(calls.at(-1)?.init?.body));
    expect(saved).toMatchObject({ content: "About 3.1 miles.", tools: [events[1].data] });
  });

  it("offers no tools to a model known not to take them", async () => {
    const bodies: Record<string, unknown>[] = [];
    const { fn } = fakeFetch((init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(sse(["Hi"]), { headers: { "content-type": "text/event-stream" } });
    });
    await collect(
      streamBrowserChat({ content: "Hi" }, new AbortController().signal, { ...target, supportsTools: false }, fn),
    );
    expect("tools" in bodies[0]).toBe(false);
  });

  it("asks again without tools when the local model refuses them", async () => {
    const bodies: Record<string, unknown>[] = [];
    const { fn } = fakeFetch((init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return bodies.length === 1
        ? Response.json({ error: { message: "llama3.2 does not support tools" } }, { status: 400 })
        : new Response(sse(["Hello"]), { headers: { "content-type": "text/event-stream" } });
    });
    const events = await collect(streamBrowserChat({ content: "Hi" }, new AbortController().signal, target, fn));
    expect(bodies.map((b) => "tools" in b)).toEqual([true, false]);
    expect(events.map((e) => e.event)).toEqual(["meta", "delta", "done"]);
  });
});

describe("memory in browser-direct turns (S24)", () => {
  it("runs the remember tool through the API, in the turn's assistant scope", async () => {
    let round = 0;
    const calls: Call[] = [];
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === "/api/conversations/turns") {
        return Response.json({
          conversation: { id: "conv1", title: "Hi", createdAt: 1, updatedAt: 1 },
          history: [{ role: "user", content: "Remember I like jazz" }],
          persona: { system: "Be Jarvis." },
          tools: null,
          assistantId: "diary",
        });
      }
      if (url.startsWith("/api/memories/scope")) {
        return Response.json({ id: "m1", content: "Likes jazz", createdAt: 1, updatedAt: 1 }, { status: 201 });
      }
      if (url.startsWith("/api/conversations/conv1/messages")) return Response.json({}, { status: 201 });
      const body =
        round++ === 0
          ? new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(
                  frame({
                    choices: [
                      {
                        delta: {
                          tool_calls: [
                            {
                              index: 0,
                              id: "call_1",
                              function: { name: "remember", arguments: '{"fact":"Likes jazz"}' },
                            },
                          ],
                        },
                      },
                    ],
                  }),
                );
                c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }));
                c.close();
              },
            })
          : sse(["Noted."]);
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    });
    const events = await collect(
      streamBrowserChat({ content: "Remember I like jazz" }, new AbortController().signal, target, fn),
    );
    expect(events.find((e) => e.event === "tool")?.data).toMatchObject({
      name: "remember",
      ok: true,
      summary: "Likes jazz",
    });
    const save = calls.find((c) => c.url.startsWith("/api/memories/scope"));
    expect(save?.url).toBe("/api/memories/scope?assistantId=diary");
    expect(JSON.parse(String(save?.init?.body))).toEqual({ content: "Likes jazz" });
  });
});

describe("web tools in browser-direct turns (S25)", () => {
  it("fetches through the Worker, never from the page, and sends the shared location for the weather", async () => {
    let round = 0;
    const calls: Call[] = [];
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === "/api/conversations/turns") {
        return Response.json({
          conversation: { id: "conv1", title: "Hi", createdAt: 1, updatedAt: 1 },
          history: [{ role: "user", content: "Weather here?" }],
          persona: { system: "Be Jarvis." },
          tools: ["get_weather", "fetch_page"],
          assistantId: "jarvis",
        });
      }
      if (url === "/api/web/weather") {
        return Response.json({
          place: "your location",
          temperatureC: 14,
          feelsLikeC: 13,
          condition: "light rain",
          windKph: 11,
          highC: 16,
          lowC: 10,
          rainChance: null,
        });
      }
      if (url.startsWith("/api/conversations/conv1/messages")) return Response.json({}, { status: 201 });
      const body =
        round++ === 0
          ? new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(
                  frame({
                    choices: [
                      {
                        delta: {
                          tool_calls: [{ index: 0, id: "call_1", function: { name: "get_weather", arguments: "{}" } }],
                        },
                      },
                    ],
                  }),
                );
                c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }));
                c.close();
              },
            })
          : sse(["Mild."]);
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    });
    const events = await collect(
      streamBrowserChat(
        { content: "Weather here?", location: { latitude: 51.50735, longitude: -0.12776 } },
        new AbortController().signal,
        target,
        fn,
      ),
    );
    expect(events.find((e) => e.event === "tool")?.data).toMatchObject({
      name: "get_weather",
      ok: true,
      summary: "your location: 14°C and light rain (feels like 13°C), wind 11 km/h, today 10 to 16°C",
    });
    const weather = calls.find((c) => c.url === "/api/web/weather");
    expect(JSON.parse(String(weather?.init?.body))).toEqual({ latitude: 51.51, longitude: -0.13 });
    // Only the model (the browser-direct connection) and the app's own API were called.
    expect(calls.every((c) => c.url.startsWith("/api/") || c.url.startsWith(String(target.connection.baseUrl)))).toBe(
      true,
    );
  });

  it("returns a refused page to the model as an error", async () => {
    const { httpWebAccess } = await import("./web-client");
    const web = httpWebAccess(
      vi.fn(async () =>
        Response.json(
          { error: "web_failed", message: "Link-local and metadata addresses can never be used." },
          { status: 422 },
        ),
      ),
      { search: false },
    );
    await expect(web.fetchPage("http://169.254.169.254/", new AbortController().signal)).rejects.toThrow(
      "Link-local and metadata addresses can never be used.",
    );
    expect(web.search).toBeUndefined();
  });
});

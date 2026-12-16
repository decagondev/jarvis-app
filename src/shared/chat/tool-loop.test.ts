import { describe, expect, it } from "vitest";
import type { ChatEvent, ChatModel, ChatRequest } from "../ports/chat";
import { createToolRegistry } from "../tools/registry";
import { runToolLoop, TOOL_GUIDANCE, type ToolLoopEvent } from "./tool-loop";

/** A model that plays one scripted response per round and records every request. */
function scripted(rounds: ChatEvent[][]) {
  const requests: ChatRequest[] = [];
  const model: ChatModel = {
    async *stream(req) {
      requests.push(structuredClone(req));
      for (const e of rounds[requests.length - 1] ?? [{ type: "done", finishReason: "stop" }]) yield e;
    },
  };
  return { model, requests };
}

const REQ: ChatRequest = {
  model: "m",
  system: "Be Jarvis.",
  messages: [{ role: "user", content: "6 times 7, and a timer?" }],
};
const ctx = { timeZone: "UTC", now: () => new Date(0), signal: new AbortController().signal };

async function run(model: ChatModel, opts: Partial<Parameters<typeof runToolLoop>[2]> = {}) {
  const out: ToolLoopEvent[] = [];
  for await (const e of runToolLoop(model, REQ, { tools: createToolRegistry(), ctx, signal: ctx.signal, ...opts }))
    out.push(e);
  return out;
}

const call = (id: string, name: string, args: unknown): ChatEvent => ({
  type: "tool_call",
  call: { id, name, arguments: JSON.stringify(args) },
});

describe("the tool loop (S23)", () => {
  it("runs the calls, sends the results back, and streams the answer", async () => {
    const { model, requests } = scripted([
      [
        { type: "delta", text: "Let me check. " },
        call("c1", "calculate", { expression: "6*7" }),
        call("c2", "set_timer", { seconds: 60, label: "tea" }),
        { type: "usage", inputTokens: 10, outputTokens: 5 },
        { type: "done", finishReason: "tool_calls" },
      ],
      [
        { type: "delta", text: "It's 42, and your tea timer is set." },
        { type: "usage", inputTokens: 30, outputTokens: 8 },
        { type: "done", finishReason: "stop" },
      ],
    ]);
    const events = await run(model);
    expect(events).toEqual([
      { type: "delta", text: "Let me check. " },
      {
        type: "tool",
        run: {
          id: "c1",
          name: "calculate",
          runs: "server",
          ok: true,
          args: { expression: "6*7" },
          summary: "6*7 = 42",
        },
      },
      {
        type: "tool",
        run: {
          id: "c2",
          name: "set_timer",
          runs: "client",
          ok: true,
          args: { seconds: 60, label: "tea" },
          summary: "tea timer set for 1 min",
        },
      },
      { type: "delta", text: "It's 42, and your tea timer is set." },
      { type: "usage", inputTokens: 40, outputTokens: 13 },
      { type: "done", finishReason: "stop" },
    ]);
    // Round two replays the call and both results.
    expect(requests[1].messages.slice(1)).toEqual([
      {
        role: "assistant",
        content: "Let me check. ",
        toolCalls: [
          { id: "c1", name: "calculate", arguments: '{"expression":"6*7"}' },
          { id: "c2", name: "set_timer", arguments: '{"seconds":60,"label":"tea"}' },
        ],
      },
      { role: "tool", toolCallId: "c1", content: "42" },
      {
        role: "tool",
        toolCallId: "c2",
        content: "tea timer set for 1 min. It will chime on the user's device when it ends.",
      },
    ]);
    expect(requests[0].tools?.map((t) => t.name)).toEqual([
      "get_current_time",
      "calculate",
      "convert_units",
      "set_timer",
    ]);
    expect(requests[0].system).toBe(`Be Jarvis.\n\n${TOOL_GUIDANCE}`);
  });

  it("offers no tools on the last round, so the model has to answer", async () => {
    const asks = [
      call("c", "calculate", { expression: "1+1" }),
      { type: "done", finishReason: "tool_calls" } as ChatEvent,
    ];
    const { model, requests } = scripted([asks, asks, asks]);
    const events = await run(model, { maxRounds: 3 });
    expect(requests.map((r) => Boolean(r.tools))).toEqual([true, true, false]);
    expect(events.filter((e) => e.type === "tool")).toHaveLength(2);
    expect(events.at(-1)).toEqual({ type: "done", finishReason: "stop" });
    expect(requests[2].system).toBe("Be Jarvis.");
  });

  it("offers nothing without a registry or with an empty allow-list", async () => {
    for (const tools of [null, createToolRegistry([])]) {
      const { model, requests } = scripted([
        [
          { type: "delta", text: "Hi" },
          { type: "done", finishReason: "stop" },
        ],
      ]);
      await run(model, { tools });
      expect(requests[0].tools).toBeUndefined();
      expect(requests[0].system).toBe("Be Jarvis.");
    }
  });

  it("asks again without tools when the model refuses them (400 before any output)", async () => {
    const { model, requests } = scripted([
      [{ type: "error", error: { kind: "bad_request", message: "model does not support tools", httpStatus: 400 } }],
      [
        { type: "delta", text: "Hello" },
        { type: "done", finishReason: "stop" },
      ],
    ]);
    const events = await run(model);
    expect(requests.map((r) => Boolean(r.tools))).toEqual([true, false]);
    expect(events).toEqual([
      { type: "delta", text: "Hello" },
      { type: "done", finishReason: "stop" },
    ]);
  });

  it("passes other errors through once, after the usage so far", async () => {
    const { model, requests } = scripted([
      [
        { type: "usage", inputTokens: 3, outputTokens: 0 },
        { type: "error", error: { kind: "auth", message: "bad key" } },
      ],
    ]);
    expect(await run(model)).toEqual([
      { type: "usage", inputTokens: 3, outputTokens: 0 },
      { type: "error", error: { kind: "auth", message: "bad key" } },
    ]);
    expect(requests).toHaveLength(1);
  });

  it("feeds a failing call back as an error and lets the model recover", async () => {
    const { model, requests } = scripted([
      [call("c1", "calculate", { expression: "1/0" }), { type: "done", finishReason: "tool_calls" }],
      [
        { type: "delta", text: "That's undefined." },
        { type: "done", finishReason: "stop" },
      ],
    ]);
    const events = await run(model);
    expect(events[0]).toMatchObject({ type: "tool", run: { ok: false, summary: "Division by zero." } });
    expect(requests[1].messages.at(-1)).toEqual({
      role: "tool",
      toolCallId: "c1",
      content: "Error: Division by zero.",
    });
  });

  it("stops between calls when aborted", async () => {
    const ac = new AbortController();
    const { model, requests } = scripted([
      [
        call("c1", "calculate", { expression: "1" }),
        call("c2", "calculate", { expression: "2" }),
        { type: "done", finishReason: "tool_calls" },
      ],
    ]);
    const events: ToolLoopEvent[] = [];
    for await (const e of runToolLoop(model, REQ, { tools: createToolRegistry(), ctx, signal: ac.signal })) {
      events.push(e);
      if (e.type === "tool") ac.abort();
    }
    expect(events.map((e) => e.type)).toEqual(["tool", "done"]);
    expect(events.at(-1)).toEqual({ type: "done", finishReason: "aborted" });
    expect(requests).toHaveLength(1);
  });

  it("answers at most eight calls from one response", async () => {
    const many = Array.from({ length: 10 }, (_, i) => call(`c${i}`, "calculate", { expression: `${i}` }));
    const { model, requests } = scripted([[...many, { type: "done", finishReason: "tool_calls" }]]);
    const events = await run(model);
    const runs = events.flatMap((e) => (e.type === "tool" ? [e.run] : []));
    expect(runs.filter((r) => r.ok)).toHaveLength(8);
    expect(runs.slice(8).map((r) => r.summary)).toEqual([
      "Too many tool calls at once.",
      "Too many tool calls at once.",
    ]);
    expect(requests[1].messages.filter((m) => m.role === "tool")).toHaveLength(10);
  });
});

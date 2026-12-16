import { describe, expect, it, vi } from "vitest";
import { FRIENDLY_ERRORS, type ProviderErrorKind } from "../errors";
import type { ChatEvent, ChatModel, ChatRequest } from "../ports/chat";
import { fallbackChatModel } from "./fallback";

const REQ: ChatRequest = { model: "primary", system: "s", maxTokens: 10, messages: [{ role: "user", content: "hi" }] };

function scripted(...turns: ChatEvent[][]): ChatModel & { models: string[] } {
  const models: string[] = [];
  return {
    models,
    async *stream(req) {
      models.push(req.model);
      for (const e of turns.shift() ?? []) yield e;
    },
  };
}
const fail = (kind: ProviderErrorKind): ChatEvent => ({
  type: "error",
  error: { kind, message: FRIENDLY_ERRORS[kind] },
});
const reply = (text: string): ChatEvent[] => [
  { type: "delta", text },
  { type: "done", finishReason: "stop" },
];
const collect = async (m: ChatModel, signal = new AbortController().signal) => {
  const out: ChatEvent[] = [];
  for await (const e of m.stream(REQ, signal)) out.push(e);
  return out;
};

describe("the fallback chain (S27)", () => {
  it("answers with the first model when it works", async () => {
    const a = scripted(reply("A"));
    const b = scripted(reply("B"));
    const chain = fallbackChatModel([
      { chat: a, model: "a-1" },
      { chat: b, model: "b-1" },
    ]);
    expect(await collect(chain)).toEqual(reply("A"));
    expect(a.models).toEqual(["a-1"]);
    expect(b.models).toEqual([]);
    expect(chain.current().model).toBe("a-1");
  });

  it.each(["rate_limit", "upstream", "network"] as const)("moves on after %s before the first output", async (kind) => {
    const a = scripted([fail(kind)]);
    const b = scripted(reply("B"));
    const onSwitch = vi.fn();
    const chain = fallbackChatModel(
      [
        { chat: a, model: "a-1" },
        { chat: b, model: "b-1" },
      ],
      onSwitch,
    );
    expect(await collect(chain)).toEqual(reply("B"));
    expect(b.models).toEqual(["b-1"]);
    expect(onSwitch).toHaveBeenCalledWith(
      expect.objectContaining({ model: "a-1" }),
      expect.objectContaining({ model: "b-1" }),
      { kind, message: FRIENDLY_ERRORS[kind] },
    );
    expect(chain.current().model).toBe("b-1");
  });

  it.each(["auth", "bad_request", "context_length", "not_found"] as const)(
    "doesn't move on for %s, which another model won't fix",
    async (kind) => {
      const b = scripted(reply("B"));
      const chain = fallbackChatModel([
        { chat: scripted([fail(kind)]), model: "a-1" },
        { chat: b, model: "b-1" },
      ]);
      expect(await collect(chain)).toEqual([fail(kind)]);
      expect(b.models).toEqual([]);
    },
  );

  it("reports the last model's failure when every model fails", async () => {
    const chain = fallbackChatModel([
      { chat: scripted([fail("rate_limit")]), model: "a-1" },
      { chat: scripted([fail("upstream")]), model: "b-1" },
    ]);
    expect(await collect(chain)).toEqual([fail("upstream")]);
  });

  it("never switches once a model has started, and later tool rounds stay with it", async () => {
    const a = scripted([{ type: "delta", text: "Par" }, fail("upstream")], [fail("rate_limit")]);
    const b = scripted(reply("B"));
    const chain = fallbackChatModel([
      { chat: a, model: "a-1" },
      { chat: b, model: "b-1" },
    ]);
    expect(await collect(chain)).toEqual([{ type: "delta", text: "Par" }, fail("upstream")]);
    expect(await collect(chain)).toEqual([fail("rate_limit")]);
    expect(b.models).toEqual([]);
  });

  it("treats a thrown adapter error as unreachable, and doesn't fall back once stopped", async () => {
    const broken: ChatModel = {
      // biome-ignore lint/correctness/useYield: it fails before yielding, as a broken adapter would
      async *stream() {
        throw new Error("boom");
      },
    };
    const chain = fallbackChatModel([
      { chat: broken, model: "a-1" },
      { chat: scripted(reply("B")), model: "b-1" },
    ]);
    expect(await collect(chain)).toEqual(reply("B"));
    const stop = new AbortController();
    stop.abort();
    const b = scripted(reply("B"));
    const stopped = fallbackChatModel([
      { chat: scripted([fail("network")]), model: "a-1" },
      { chat: b, model: "b-1" },
    ]);
    expect(await collect(stopped, stop.signal)).toEqual([fail("network")]);
    expect(b.models).toEqual([]);
  });
});

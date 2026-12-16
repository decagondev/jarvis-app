import { describe, expect, it } from "vitest";
import { parseAnthropicStream } from "../../../shared/streaming/anthropic-sse";
import type { SseMessage } from "../../../shared/streaming/sse";
import { toAnthropicBody } from "./chat";

async function* events(...evs: Record<string, unknown>[]): AsyncGenerator<SseMessage> {
  for (const e of evs) yield { event: String(e.type), data: JSON.stringify(e) };
}
async function collect<T>(it: AsyncIterable<T>) {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("Anthropic stream parser (S10)", () => {
  it("accumulates tool_use input JSON and maps stop reasons", async () => {
    const out = await collect(
      parseAnthropicStream(
        events(
          { type: "message_start", message: { usage: { input_tokens: 20, output_tokens: 1 } } },
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "tool_use", id: "toolu_1", name: "get_time" },
          },
          { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"tz":' } },
          { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '"UTC"}' } },
          { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 15 } },
          { type: "message_stop" },
        ),
      ),
    );
    expect(out).toEqual([
      { type: "tool_call", call: { id: "toolu_1", name: "get_time", arguments: '{"tz":"UTC"}' } },
      { type: "usage", inputTokens: 20, outputTokens: 15 },
      { type: "done", finishReason: "tool_calls" },
    ]);
  });

  it("maps max_tokens to length and a mid-stream error to an error event", async () => {
    const length = await collect(
      parseAnthropicStream(
        events({ type: "message_delta", delta: { stop_reason: "max_tokens" } }, { type: "message_stop" }),
      ),
    );
    expect(length.at(-1)).toEqual({ type: "done", finishReason: "length" });
    const err = await collect(parseAnthropicStream(events({ type: "error", error: { type: "overloaded_error" } })));
    expect(err).toEqual([
      { type: "error", error: { kind: "upstream", message: "The provider reported an error mid-stream." } },
    ]);
  });
});

describe("Anthropic request mapping (S10)", () => {
  it("separates the system prompt, requires max_tokens and merges same-role turns", () => {
    const body = toAnthropicBody({
      model: "claude-x",
      system: "Be brief.",
      messages: [
        { role: "user", content: "a" },
        { role: "user", content: "b" },
        { role: "assistant", content: "c" },
        { role: "user", content: "d" },
      ],
    });
    expect(body).toEqual({
      model: "claude-x",
      max_tokens: 2048,
      stream: true,
      system: "Be brief.",
      messages: [
        { role: "user", content: "a\n\nb" },
        { role: "assistant", content: "c" },
        { role: "user", content: "d" },
      ],
    });
  });
});

import { describe, expect, it } from "vitest";
import { parseOpenAIChatStream } from "./openai-sse";
import { decodeSse, encodeSse, type SseMessage } from "./sse";

function streamOf(...chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect<T>(it: AsyncIterable<T>) {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

async function* fromData(...data: string[]): AsyncGenerator<SseMessage> {
  for (const d of data) yield { event: "message", data: d };
}

describe("SSE decoder", () => {
  it("handles split chunks, CRLF, comments, named events and multi-line data", async () => {
    const msgs = await collect(
      decodeSse(
        streamOf(
          ": keep-alive\r\n\r\nevent: del",
          'ta\r\ndata: {"a":1}\r\n\r\ndata: line1\ndata: line2\n\n',
          "data: tail",
        ),
      ),
    );
    expect(msgs).toEqual([
      { event: "delta", data: '{"a":1}' },
      { event: "message", data: "line1\nline2" },
      { event: "message", data: "tail" },
    ]);
  });

  it("round-trips the encoder", async () => {
    const text = encodeSse("delta", { text: "a\nb" });
    expect(await collect(decodeSse(streamOf(text)))).toEqual([{ event: "delta", data: '{"text":"a\\nb"}' }]);
  });
});

describe("OpenAI-compatible stream parser", () => {
  const chunk = (o: unknown) => JSON.stringify(o);

  it("yields deltas, then usage, then done", async () => {
    const events = await collect(
      parseOpenAIChatStream(
        fromData(
          chunk({ choices: [{ delta: { role: "assistant", content: "" } }] }),
          chunk({ choices: [{ delta: { content: "Hel" } }] }),
          chunk({ choices: [{ delta: { content: "lo" }, finish_reason: null }] }),
          chunk({ choices: [{ delta: {}, finish_reason: "stop" }] }),
          chunk({ choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } }),
          "[DONE]",
        ),
      ),
    );
    expect(events).toEqual([
      { type: "delta", text: "Hel" },
      { type: "delta", text: "lo" },
      { type: "usage", inputTokens: 9, outputTokens: 2 },
      { type: "done", finishReason: "stop" },
    ]);
  });

  it("accumulates tool-call fragments and maps the finish reason", async () => {
    const events = await collect(
      parseOpenAIChatStream(
        fromData(
          chunk({
            choices: [
              { delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "get_", arguments: '{"a"' } }] } },
            ],
          }),
          chunk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "time", arguments: ":1}" } }] } }] }),
          chunk({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
        ),
      ),
    );
    expect(events).toEqual([
      { type: "tool_call", call: { id: "c1", name: "get_time", arguments: '{"a":1}' } },
      { type: "done", finishReason: "tool_calls" },
    ]);
  });

  it("skips junk lines and reports a mid-stream error", async () => {
    const events = await collect(
      parseOpenAIChatStream(fromData("not json", chunk({ error: { message: "overloaded" } }))),
    );
    expect(events).toEqual([
      { type: "error", error: { kind: "upstream", message: "The provider reported an error mid-stream." } },
    ]);
  });

  it("ends with done even when the stream stops without [DONE]", async () => {
    const events = await collect(parseOpenAIChatStream(fromData(chunk({ choices: [{ delta: { content: "x" } }] }))));
    expect(events.at(-1)).toEqual({ type: "done", finishReason: "stop" });
  });
});

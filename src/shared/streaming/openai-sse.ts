// Maps an OpenAI-compatible chat-completions SSE stream to ChatEvents. Shared so the Worker adapter and
// the browser-direct client (S12) use exactly the same parser.
import type { ChatEvent, FinishReason, ToolCall } from "../ports/chat";
import type { SseMessage } from "./sse";

type Chunk = {
  choices?: { delta?: { content?: string | null; tool_calls?: ToolCallDelta[] }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
};
type ToolCallDelta = { index?: number; id?: string; function?: { name?: string; arguments?: string } };

const FINISH: Record<string, FinishReason> = {
  stop: "stop",
  length: "length",
  tool_calls: "tool_calls",
  function_call: "tool_calls",
};

/**
 * Yields deltas as they arrive, accumulates tool-call fragments, and ends with usage (if reported) and a
 * single `done`. Does not emit `error` for HTTP failures (the adapter handles those before streaming).
 */
export async function* parseOpenAIChatStream(messages: AsyncIterable<SseMessage>): AsyncGenerator<ChatEvent> {
  let finish: FinishReason | null = null;
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  const tools = new Map<number, ToolCall>();
  for await (const msg of messages) {
    if (msg.data === "[DONE]") break;
    let chunk: Chunk;
    try {
      chunk = JSON.parse(msg.data) as Chunk;
    } catch {
      continue; // keep-alives and junk lines
    }
    if (chunk.error) {
      yield { type: "error", error: { kind: "upstream", message: "The provider reported an error mid-stream." } };
      return;
    }
    const choice = chunk.choices?.[0];
    const text = choice?.delta?.content;
    if (text) yield { type: "delta", text };
    for (const t of choice?.delta?.tool_calls ?? []) {
      const i = t.index ?? 0;
      const prev = tools.get(i) ?? { id: "", name: "", arguments: "" };
      tools.set(i, {
        id: t.id ?? prev.id,
        name: prev.name + (t.function?.name ?? ""),
        arguments: prev.arguments + (t.function?.arguments ?? ""),
      });
    }
    if (choice?.finish_reason) finish = FINISH[choice.finish_reason] ?? "stop";
    if (chunk.usage && typeof chunk.usage.prompt_tokens === "number") {
      usage = { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens ?? 0 };
    }
  }
  for (const call of tools.values()) yield { type: "tool_call", call };
  if (usage) yield { type: "usage", ...usage };
  yield { type: "done", finishReason: finish ?? "stop" };
}

// Maps an Anthropic Messages SSE stream to ChatEvents (pure; shared like the OpenAI parser).
// Events: message_start (input usage), content_block_start/delta/stop (text or tool_use JSON),
// message_delta (stop_reason, output usage), message_stop, ping, error.
import type { ChatEvent, FinishReason, ToolCall } from "../ports/chat";
import type { SseMessage } from "./sse";

const STOP: Record<string, FinishReason> = {
  end_turn: "stop",
  stop_sequence: "stop",
  max_tokens: "length",
  tool_use: "tool_calls",
  pause_turn: "stop",
  refusal: "stop",
};

type AnyEvent = {
  type?: string;
  index?: number;
  message?: { usage?: { input_tokens?: number; output_tokens?: number } };
  content_block?: { type?: string; id?: string; name?: string };
  delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string | null };
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { type?: string; message?: string };
};

export async function* parseAnthropicStream(messages: AsyncIterable<SseMessage>): AsyncGenerator<ChatEvent> {
  let input = 0;
  let output = 0;
  let sawUsage = false;
  let finish: FinishReason | null = null;
  const tools = new Map<number, ToolCall>();
  for await (const msg of messages) {
    let ev: AnyEvent;
    try {
      ev = JSON.parse(msg.data) as AnyEvent;
    } catch {
      continue;
    }
    switch (ev.type ?? msg.event) {
      case "message_start":
        input = ev.message?.usage?.input_tokens ?? input;
        output = ev.message?.usage?.output_tokens ?? output;
        sawUsage = ev.message?.usage !== undefined;
        break;
      case "content_block_start":
        if (ev.content_block?.type === "tool_use") {
          tools.set(ev.index ?? 0, { id: ev.content_block.id ?? "", name: ev.content_block.name ?? "", arguments: "" });
        }
        break;
      case "content_block_delta":
        if (ev.delta?.type === "text_delta" && ev.delta.text) yield { type: "delta", text: ev.delta.text };
        else if (ev.delta?.type === "input_json_delta") {
          const call = tools.get(ev.index ?? 0);
          if (call) call.arguments += ev.delta.partial_json ?? "";
        }
        break;
      case "message_delta":
        if (ev.delta?.stop_reason) finish = STOP[ev.delta.stop_reason] ?? "stop";
        if (ev.usage) {
          output = ev.usage.output_tokens ?? output;
          input = ev.usage.input_tokens ?? input;
          sawUsage = true;
        }
        break;
      case "error": {
        const type = ev.error?.type ?? "";
        const kind =
          type === "overloaded_error" || type === "api_error"
            ? "upstream"
            : type === "rate_limit_error"
              ? "rate_limit"
              : "upstream";
        yield { type: "error", error: { kind, message: "The provider reported an error mid-stream." } };
        return;
      }
      case "message_stop":
        for (const call of tools.values()) yield { type: "tool_call", call };
        if (sawUsage) yield { type: "usage", inputTokens: input, outputTokens: output };
        yield { type: "done", finishReason: finish ?? "stop" };
        return;
    }
  }
  // The stream ended without message_stop: report what we have.
  for (const call of tools.values()) yield { type: "tool_call", call };
  if (sawUsage) yield { type: "usage", inputTokens: input, outputTokens: output };
  yield { type: "done", finishReason: finish ?? "stop" };
}

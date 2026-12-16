import { DEFAULT_MAX_TOKENS } from "../../../shared/assistant/defaults";
import { startStream } from "../../../shared/llm/http/stream-request";
import type { ChatEvent, ChatModel, ChatRequest } from "../../../shared/ports/chat";
import { parseAnthropicStream } from "../../../shared/streaming/anthropic-sse";
import { decodeSse } from "../../../shared/streaming/sse";
import { type FetchLike, joinUrl } from "../http/test-request";
import { ANTHROPIC_VERSION } from "./tester";

/**
 * Maps the normalised request to the Messages API: the system prompt is a separate field, only user and
 * assistant turns go in `messages` (consecutive same-role turns are merged, as the API requires
 * alternation), and `max_tokens` is always sent because it is required.
 */
export function toAnthropicBody(req: ChatRequest) {
  const system = [req.system, ...req.messages.filter((m) => m.role === "system").map((m) => m.content)]
    .filter(Boolean)
    .join("\n\n");
  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of req.messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const prev = messages.at(-1);
    if (prev && prev.role === m.role) prev.content += `\n\n${m.content}`;
    else messages.push({ role: m.role, content: m.content });
  }
  return {
    model: req.model,
    max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
    stream: true,
    ...(system ? { system } : {}),
    messages,
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
  };
}

export function createAnthropicChatModel(opts: {
  baseUrl: string;
  apiKey: string | null;
  fetch: FetchLike;
}): ChatModel {
  return {
    async *stream(req, signal): AsyncGenerator<ChatEvent> {
      const headers = new Headers({
        "content-type": "application/json",
        accept: "text/event-stream",
        "anthropic-version": ANTHROPIC_VERSION,
      });
      if (opts.apiKey) headers.set("x-api-key", opts.apiKey);
      const start = await startStream(
        opts.fetch,
        joinUrl(opts.baseUrl, "/messages"),
        headers,
        toAnthropicBody(req),
        signal,
      );
      if (!start.ok) {
        yield "aborted" in start ? { type: "done", finishReason: "aborted" } : { type: "error", error: start.error };
        return;
      }
      try {
        for await (const event of parseAnthropicStream(decodeSse(start.body))) {
          if (signal.aborted) break;
          yield event;
          if (event.type === "done" || event.type === "error") return;
        }
      } catch {
        if (!signal.aborted) {
          yield { type: "error", error: { kind: "network", message: "The provider's stream was cut off." } };
          return;
        }
      }
      yield { type: "done", finishReason: "aborted" };
    },
  };
}

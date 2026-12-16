import type { ChatEvent, ChatModel, ChatRequest } from "../../../shared/ports/chat";
import { parseOpenAIChatStream } from "../../../shared/streaming/openai-sse";
import { decodeSse } from "../../../shared/streaming/sse";
import { startStream } from "../http/stream-request";
import { type FetchLike, joinUrl } from "../http/test-request";

export type OpenAICompatibleChatOptions = {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  /** Ask for a final usage chunk (`stream_options.include_usage`); some servers reject the field. */
  includeUsage?: boolean;
  fetch: FetchLike;
};

/** Builds the chat-completions body: the system prompt becomes the first message. */
export function toOpenAIBody(req: ChatRequest, includeUsage: boolean) {
  return {
    model: req.model,
    stream: true,
    messages: [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ],
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
    ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
  };
}

/** One streaming adapter for OpenAI, OpenRouter, Groq, xAI, Ollama (/v1) and custom servers. */
export function createOpenAICompatibleChatModel(opts: OpenAICompatibleChatOptions): ChatModel {
  return {
    async *stream(req, signal): AsyncGenerator<ChatEvent> {
      const headers = new Headers(opts.extraHeaders);
      headers.set("content-type", "application/json");
      headers.set("accept", "text/event-stream");
      if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
      const start = await startStream(
        opts.fetch,
        joinUrl(opts.baseUrl, "/chat/completions"),
        headers,
        toOpenAIBody(req, opts.includeUsage ?? true),
        signal,
      );
      if (!start.ok) {
        yield "aborted" in start ? { type: "done", finishReason: "aborted" } : { type: "error", error: start.error };
        return;
      }
      try {
        for await (const event of parseOpenAIChatStream(decodeSse(start.body))) {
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

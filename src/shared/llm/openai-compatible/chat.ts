import type { ChatEvent, ChatMessage, ChatModel, ChatRequest } from "../../ports/chat";
import { parseOpenAIChatStream } from "../../streaming/openai-sse";
import { decodeSse } from "../../streaming/sse";
import { startStream } from "../http/stream-request";
import { type FetchLike, joinUrl } from "../http/url";

export type OpenAICompatibleChatOptions = {
  baseUrl: string;
  apiKey: string | null;
  extraHeaders?: Record<string, string>;
  /** Ask for a final usage chunk (`stream_options.include_usage`); some servers reject the field. */
  includeUsage?: boolean;
  fetch: FetchLike;
};

/** One message in chat-completions form: tool calls on assistant turns, `tool_call_id` on results (S23). */
function toOpenAIMessage(m: ChatMessage) {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId ?? "", content: m.content };
  if (m.role === "assistant" && m.toolCalls?.length) {
    return {
      role: "assistant",
      content: m.content || null,
      tool_calls: m.toolCalls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: c.arguments },
      })),
    };
  }
  if (m.role === "user" && m.images?.length) {
    // Images as data URLs beside the text (S44); OpenAI, OpenRouter, Groq, xAI and Ollama's /v1 all take this.
    return {
      role: "user",
      content: [
        { type: "text", text: m.content },
        ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } })),
      ],
    };
  }
  return { role: m.role, content: m.content };
}

/** Builds the chat-completions body: the system prompt becomes the first message. */
export function toOpenAIBody(req: ChatRequest, includeUsage: boolean) {
  return {
    model: req.model,
    stream: true,
    messages: [...(req.system ? [{ role: "system", content: req.system }] : []), ...req.messages.map(toOpenAIMessage)],
    ...(req.tools?.length
      ? {
          tools: req.tools.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.parameters },
          })),
        }
      : {}),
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

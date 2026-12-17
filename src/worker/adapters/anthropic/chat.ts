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
  // Content blocks (S23): tool calls are `tool_use` blocks on the assistant turn, and their results are
  // `tool_result` blocks on the next user turn.
  const messages: { role: "user" | "assistant"; content: Block[] }[] = [];
  for (const m of req.messages) {
    if (m.role === "system") continue;
    const role = m.role === "assistant" ? "assistant" : "user";
    const blocks: Block[] = [];
    if (m.role === "tool") {
      blocks.push({ type: "tool_result", tool_use_id: m.toolCallId ?? "", content: m.content });
    } else {
      // Images first, then the question about them, as Anthropic recommends (S44).
      for (const i of m.role === "user" ? (m.images ?? []) : []) {
        blocks.push({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } });
      }
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const c of m.role === "assistant" ? (m.toolCalls ?? []) : []) {
        blocks.push({ type: "tool_use", id: c.id, name: c.name, input: parseInput(c.arguments) });
      }
    }
    if (blocks.length === 0) continue;
    const prev = messages.at(-1);
    if (prev && prev.role === role) {
      const last = prev.content.at(-1);
      const first = blocks[0];
      if (last?.type === "text" && first.type === "text") {
        last.text += `\n\n${first.text}`;
        prev.content.push(...blocks.slice(1));
      } else prev.content.push(...blocks);
    } else messages.push({ role, content: blocks });
  }
  return {
    model: req.model,
    max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
    stream: true,
    ...(system ? { system } : {}),
    messages: messages.map((m) =>
      m.content.length === 1 && m.content[0].type === "text" ? { role: m.role, content: m.content[0].text } : m,
    ),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.tools?.length
      ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) }
      : {}),
  };
}

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

/** A tool call's arguments as the object Anthropic expects; anything unparseable becomes `{}`. */
function parseInput(args: string): unknown {
  try {
    const v = args.trim() ? JSON.parse(args) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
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

import type { ProviderError } from "../errors";
import type { ToolSpec } from "./tools";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ToolCall = { id: string; name: string; arguments: string };

/** An image on a user turn (S44): its media type and base64 bytes. Sent only to models that can see. */
export type ChatImage = { mime: string; data: string };

export type ChatMessage = {
  role: ChatRole;
  content: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
  images?: ChatImage[];
};

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  system?: string;
  temperature?: number;
  maxTokens?: number;
  /** Tools the model may call (S23); absent means none are offered. */
  tools?: ToolSpec[];
};

export type FinishReason = "stop" | "length" | "tool_calls" | "aborted";

/** The normalised stream every provider adapter produces (ARCHITECTURE.md §3). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | { type: "done"; finishReason: FinishReason }
  | { type: "error"; error: ProviderError };

/**
 * Streams a reply. Contract (shared test suite): zero or more `delta`/`tool_call`, at most one `usage`,
 * then exactly one terminal event, `done` or `error`. Aborting `signal` ends with `done: aborted` and
 * cancels the upstream request. Adapters never throw from the iterator.
 */
export interface ChatModel {
  stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ChatEvent>;
}

import { decodeSse } from "../../shared/streaming/sse";
import type { ChatRequestBody, ChatStartError, ChatStreamEvent } from "../../shared/validators/chat";

/** `/api/chat` refused the turn before streaming (no model, missing connection, …). */
export class ChatStartFailure extends Error {
  constructor(
    readonly code: ChatStartError["error"] | "http",
    message: string,
  ) {
    super(message);
    this.name = "ChatStartFailure";
  }
}

const START_MESSAGES: Record<string, string> = {
  no_model: "Choose a default model in Settings → Providers first.",
  not_found: "That connection no longer exists. Choose another in Settings.",
  vault_not_configured: "Key storage is not set up on the server yet.",
  key_unreadable: "The stored key can no longer be read. Enter it again in Settings.",
};

/**
 * Streams a chat turn. Uses fetch (not EventSource) so it can POST and be aborted; aborting closes
 * the connection, which cancels the provider request on the server.
 */
export async function* streamChat(body: ChatRequestBody, signal: AbortSignal): AsyncGenerator<ChatStreamEvent> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = (await res.json().catch(() => ({}))) as Partial<ChatStartError>;
    const code = err.error ?? "http";
    throw new ChatStartFailure(code, err.message ?? START_MESSAGES[code] ?? `The chat request failed (${res.status}).`);
  }
  for await (const msg of decodeSse(res.body)) {
    try {
      yield { event: msg.event, data: JSON.parse(msg.data) } as ChatStreamEvent;
    } catch {
      // ignore malformed frames
    }
  }
}

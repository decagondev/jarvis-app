import type { ProviderErrorKind } from "../../../shared/errors";
import type { ChatMessageView } from "./useChat";

type ReplyError = NonNullable<Extract<ChatMessageView, { role: "assistant" }>["error"]>;

const BY_KIND: Record<ProviderErrorKind, string> = {
  auth: "I couldn't sign in to the model provider. Check its key in Settings.",
  rate_limit: "The model is busy right now. Try again in a moment.",
  context_length: "This conversation is too long for the model. Start a new one.",
  bad_request: "The model couldn't take that request.",
  not_found: "I couldn't find that model. Choose another in Settings.",
  upstream: "The model provider is having trouble. Try again in a moment.",
  network: "I couldn't reach the model. Check your connection.",
};

const BY_START_CODE: Record<string, string> = {
  rate_limited: "You're going a bit fast for me. Give me a few seconds.",
  no_model: "I don't have a model to answer with yet. Choose one in Settings.",
};

/**
 * A short sentence to say aloud when a turn started by voice fails (S27), so someone talking to Jarvis
 * without looking hears that something went wrong. Always one of a fixed set: never the provider's own
 * message, which could be long or technical. The full message stays on screen.
 */
export function spokenError(error: ReplyError | undefined): string {
  if (error?.kind === "start") return BY_START_CODE[error.code ?? ""] ?? "Sorry, I couldn't start that reply.";
  return (error && BY_KIND[error.kind]) ?? "Sorry, something went wrong with that reply.";
}

import { z } from "zod";
import type { ProviderError } from "../errors";
import type { FinishReason } from "../ports/chat";

export const MAX_MESSAGES = 200;
export const MAX_MESSAGE_CHARS = 100_000;
export const MAX_TOTAL_CHARS = 400_000;

export const chatRequestSchema = z
  .object({
    /** Defaults to the user's default connection and model (S08). */
    connectionId: z.string().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(MAX_MESSAGE_CHARS, "That message is too long"),
        }),
      )
      .min(1)
      .max(MAX_MESSAGES, "This conversation is too long"),
  })
  .refine((v) => v.messages.at(-1)?.role === "user", { message: "The last message must be from the user" })
  .refine((v) => v.messages.reduce((n, m) => n + m.content.length, 0) <= MAX_TOTAL_CHARS, {
    message: "This conversation is too long",
  });

export type ChatRequestBody = z.infer<typeof chatRequestSchema>;

/** Events on the `/api/chat` SSE stream, in order: `meta`, `delta`*, `usage`?, then `done` or `error`. */
export type ChatStreamEvent =
  | { event: "meta"; data: { connectionId: string; connectionLabel: string; providerKind: string; model: string } }
  | { event: "delta"; data: { text: string } }
  | { event: "usage"; data: { inputTokens: number; outputTokens: number } }
  | { event: "done"; data: { finishReason: FinishReason; ttftMs: number | null; totalMs: number } }
  | { event: "error"; data: ProviderError };

/** Errors `/api/chat` answers with before any stream starts. */
export type ChatStartError = {
  error: "no_model" | "not_found" | "invalid_input" | "vault_not_configured" | "key_unreadable";
  message?: string;
};

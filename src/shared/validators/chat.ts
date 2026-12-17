import { z } from "zod";
import { attachmentInputSchema, MAX_ATTACHMENTS } from "../attachments/attachments";
import type { ProviderError, ProviderErrorKind } from "../errors";
import type { FinishReason } from "../ports/chat";
import type { ToolRun } from "../ports/tools";

export const MAX_MESSAGE_CHARS = 100_000;

/**
 * One turn. Send `content` to add a user message (a new conversation is created when `conversationId`
 * is left out), or `regenerate: true` to replace the conversation's last reply. History comes from D1.
 * S46: `editOf` replaces one of the user's messages (and everything after it) with `content`; `replyId`
 * regenerates an earlier reply, dropping the turns after it. A regenerated reply is kept as a version.
 */
export const chatRequestSchema = z
  .object({
    conversationId: z.string().min(1).max(100).optional(),
    content: z.string().trim().min(1, "Type a message").max(MAX_MESSAGE_CHARS, "That message is too long").optional(),
    regenerate: z.literal(true).optional(),
    /** The user message `content` replaces, with every message after it (S46). */
    editOf: z.string().min(1).max(100).optional(),
    /** The reply to regenerate when it isn't the last; the turns after it are dropped (S46). */
    replyId: z.string().min(1).max(100).optional(),
    /** Defaults to the user's default connection and model (S08). */
    connectionId: z.string().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    /**
     * The assistant a new conversation uses (S22); defaults to the active one. For an existing conversation it
     * only applies to a regenerated reply (S46), and the conversation keeps its own.
     */
    assistantId: z.string().min(1).max(100).optional(),
    /** The page's IANA time zone, for the date and time tool (S23); unknown zones fall back to UTC. */
    timeZone: z.string().min(1).max(64).optional(),
    /** The device's coordinates for the weather tool, sent only when the user turns location on (S25). */
    location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).optional(),
    /** The reply will be read aloud (S40): the assistant's voice style adds guidance to the system prompt. */
    spoken: z.boolean().optional(),
    /** Images and text files sent with the message (S44). */
    attachments: z
      .array(attachmentInputSchema)
      .max(MAX_ATTACHMENTS, `Attach at most ${MAX_ATTACHMENTS} files`)
      .optional(),
  })
  .refine((v) => Boolean(v.content) !== Boolean(v.regenerate), { message: "Send a message or ask to regenerate" })
  .refine((v) => !v.regenerate || v.conversationId, { message: "Regenerate needs a conversation" })
  .refine((v) => !v.attachments?.length || v.content, { message: "Attachments go with a message" })
  .refine((v) => !v.editOf || (v.content && v.conversationId), { message: "An edit needs the new text" })
  .refine((v) => !v.replyId || v.regenerate, { message: "Choose a reply to regenerate" });

/** What made a turn (S46), recorded with its usage. */
export const turnAction = (b: Pick<ChatRequestBody, "regenerate" | "editOf">) =>
  b.regenerate ? ("regenerate" as const) : b.editOf ? ("edit" as const) : ("send" as const);
export type TurnAction = ReturnType<typeof turnAction>;

export type ChatRequestBody = z.infer<typeof chatRequestSchema>;

/** Events on the `/api/chat` SSE stream, in order: `meta`, `delta`*, `usage`?, then `done` or `error`. */
export type ChatStreamEvent =
  | {
      event: "meta";
      data: {
        conversationId: string;
        title: string;
        connectionId: string;
        connectionLabel: string;
        providerKind: string;
        model: string;
      };
    }
  | { event: "delta"; data: { text: string } }
  /** S27: the assistant's model failed before answering, and a fallback answers instead. */
  | {
      event: "fallback";
      data: {
        from: { connectionLabel: string; model: string };
        to: { connectionId: string; connectionLabel: string; providerKind: string; model: string };
        reason: ProviderErrorKind;
      };
    }
  /** A tool call as it ran (S23); a `client` tool (a timer) is carried out by the page on receipt. */
  | { event: "tool"; data: ToolRun }
  | { event: "usage"; data: { inputTokens: number; outputTokens: number } }
  | { event: "done"; data: { finishReason: FinishReason; ttftMs: number | null; totalMs: number } }
  | { event: "error"; data: ProviderError };

/** Errors `/api/chat` answers with before any stream starts. */
export type ChatStartError = {
  error: "no_model" | "not_found" | "invalid_input" | "vault_not_configured" | "key_unreadable" | "rate_limited";
  message?: string;
};

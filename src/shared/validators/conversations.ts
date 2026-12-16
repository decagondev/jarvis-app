import { z } from "zod";
import { MAX_MESSAGE_CHARS } from "./chat";

export const renameConversationSchema = z.object({
  title: z.string().trim().min(1, "Give the conversation a title").max(120, "Keep the title under 120 characters"),
});

export const listConversationsQuery = z.object({ q: z.string().trim().max(100).optional() });

export type ConversationSummary = {
  id: string;
  title: string;
  /** The assistant the conversation was started with (S22). */
  assistantId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  partial: boolean;
  modelId: string | null;
  providerKind: string | null;
  ttftMs: number | null;
  createdAt: number;
};

export type ConversationDetail = ConversationSummary & { messages: StoredMessage[] };

const ms = z.number().int().min(0).max(3_600_000).nullable().optional();
const tokens = z.number().int().min(0).max(10_000_000).nullable().optional();

/** A reply produced in the browser (browser-direct connections, S12), saved after it streams. */
export const saveReplySchema = z.object({
  content: z
    .string()
    .min(1)
    .max(MAX_MESSAGE_CHARS * 2),
  partial: z.boolean(),
  providerKind: z.string().max(40).nullable().optional(),
  modelId: z.string().max(200).nullable().optional(),
  ttftMs: ms,
  latencyMs: ms,
  inputTokens: tokens,
  outputTokens: tokens,
});
export type SaveReplyInput = z.infer<typeof saveReplySchema>;

/** PATCH /api/conversations/:id/last-reply (S20): what was spoken of the last reply before an interruption. */
export const trimReplySchema = z.object({
  content: z
    .string()
    .max(MAX_MESSAGE_CHARS * 2)
    .refine((v) => v.trim().length > 0, "Nothing was spoken"),
});
export type TrimReplyInput = z.infer<typeof trimReplySchema>;

export type PreparedTurnView = {
  conversation: ConversationSummary;
  history: { role: "user" | "assistant"; content: string }[];
  /** The assistant's persona for this turn (S22). */
  persona: { system: string; temperature?: number };
};

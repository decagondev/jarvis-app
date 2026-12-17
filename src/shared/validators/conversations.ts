import { z } from "zod";
import type { AttachmentMeta } from "../attachments/attachments";
import type { SearchMatch } from "../chat/library";
import type { ToolRun } from "../ports/tools";
import { MAX_MESSAGE_CHARS } from "./chat";
import { toolRunSchema } from "./tools";

/** Rename and pin (S45): either or both. */
export const renameConversationSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Give the conversation a title")
      .max(120, "Keep the title under 120 characters")
      .optional(),
    pinned: z.boolean().optional(),
  })
  .refine((b) => b.title !== undefined || b.pinned !== undefined, "Nothing to change");

export const exportConversationQuery = z.object({ format: z.enum(["md", "json"]).default("md") });

export const listConversationsQuery = z.object({ q: z.string().trim().max(100).optional() });

export type ConversationSummary = {
  id: string;
  title: string;
  /** The assistant the conversation was started with (S22). */
  assistantId: string | null;
  createdAt: number;
  updatedAt: number;
  /** Pinned to the top of the list (S45). */
  pinned: boolean;
  /** With a search: the first message that matched, if any (S45). */
  match?: SearchMatch;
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
  /** The tools the reply used (S23). */
  tools?: ToolRun[];
  /** Images and files the user attached (S44). */
  attachments?: AttachmentMeta[];
  /** Every version of a regenerated reply, oldest first, this one included (S46). */
  versions?: ReplyVersion[];
};

/** One version of a regenerated reply (S46): what it said and which model said it. */
export type ReplyVersion = {
  id: string;
  content: string;
  partial: boolean;
  modelId: string | null;
  providerKind: string | null;
  createdAt: number;
};

export type ConversationDetail = ConversationSummary & { messages: StoredMessage[] };

const ms = z.number().int().min(0).max(3_600_000).nullable().optional();
const tokens = z.number().int().min(0).max(10_000_000).nullable().optional();

/** A reply produced in the browser (browser-direct connections, S12), saved after it streams. */
export const saveReplySchema = z
  .object({
    content: z.string().max(MAX_MESSAGE_CHARS * 2),
    /** Tools the reply used (S23), as the page ran them. */
    tools: z.array(toolRunSchema).max(32).optional(),
    /** What made the turn (S46), for usage. */
    action: z.enum(["send", "edit", "regenerate"]).optional(),
    partial: z.boolean(),
    providerKind: z.string().max(40).nullable().optional(),
    modelId: z.string().max(200).nullable().optional(),
    ttftMs: ms,
    latencyMs: ms,
    inputTokens: tokens,
    outputTokens: tokens,
  })
  .refine((v) => v.content.length > 0 || Boolean(v.tools?.length), { message: "Nothing to save", path: ["content"] });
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
  /** The tools the assistant may use (S23); null means every built-in tool. */
  tools?: string[] | null;
  /** The assistant the turn runs as, whose memory the page's memory tools use (S24). */
  assistantId?: string;
};

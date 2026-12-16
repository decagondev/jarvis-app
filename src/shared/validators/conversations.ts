import { z } from "zod";

export const renameConversationSchema = z.object({
  title: z.string().trim().min(1, "Give the conversation a title").max(120, "Keep the title under 120 characters"),
});

export const listConversationsQuery = z.object({ q: z.string().trim().max(100).optional() });

export type ConversationSummary = { id: string; title: string; createdAt: number; updatedAt: number };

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

import { titleFrom } from "../../../shared/chat/context";
import type { ChatMessage } from "../../../shared/ports/chat";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import type { conversationsRepo } from "./conversations.repo";

type Repo = ReturnType<typeof conversationsRepo>;

export type PreparedTurn =
  | { ok: true; conversation: ConversationSummary; history: ChatMessage[] }
  | { ok: false; status: 400 | 404; error: "not_found" | "invalid_input"; message: string };

/**
 * Finds or creates the conversation, records the user's message (or drops the last reply when
 * regenerating) and returns the stored history to send.
 */
export async function prepareTurn(repo: Repo, userId: string, body: ChatRequestBody): Promise<PreparedTurn> {
  let conversation: ConversationSummary | null;
  if (body.conversationId) {
    conversation = await repo.get(userId, body.conversationId);
    if (!conversation)
      return { ok: false, status: 404, error: "not_found", message: "That conversation no longer exists." };
  } else {
    conversation = await repo.create(userId, titleFrom(body.content ?? ""));
  }
  if (body.content) {
    await repo.addMessage({ conversationId: conversation.id, role: "user", content: body.content });
  } else {
    const rows = await repo.messages(conversation.id);
    const last = rows.at(-1);
    if (last?.role === "assistant") await repo.deleteMessage(conversation.id, last.id);
  }
  const rows = await repo.messages(conversation.id);
  const history: ChatMessage[] = rows
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  if (history.at(-1)?.role !== "user") {
    return { ok: false, status: 400, error: "invalid_input", message: "There is no message to reply to." };
  }
  return { ok: true, conversation, history };
}

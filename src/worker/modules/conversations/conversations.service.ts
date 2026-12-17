import { imageMatchesType } from "../../../shared/attachments/attachments";
import { titleFrom } from "../../../shared/chat/context";
import type { ChatMessage } from "../../../shared/ports/chat";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import type { attachmentsRepo } from "../attachments/attachments.repo";
import { historyWithAttachments, recentUserMessages } from "../attachments/history";
import type { conversationsRepo } from "./conversations.repo";

type Repo = ReturnType<typeof conversationsRepo>;
type Files = ReturnType<typeof attachmentsRepo>;

export type PreparedTurn =
  | { ok: true; conversation: ConversationSummary; history: ChatMessage[] }
  | { ok: false; status: 400 | 404; error: "not_found" | "invalid_input"; message: string };

/**
 * Finds or creates the conversation, records the user's message (or drops the last reply when
 * regenerating) and returns the stored history to send.
 */
export async function prepareTurn(
  repo: Repo,
  userId: string,
  body: ChatRequestBody,
  /** Recorded on a new conversation (S22). */
  assistantId: string | null = null,
  /** Attachments (S44): where they're stored, and whether the model can see images. */
  attach?: { files: Files; sees: boolean },
): Promise<PreparedTurn> {
  // An image must really be its type before anything is saved, so nothing else can pose as one.
  if (body.attachments?.some((a) => a.kind === "image" && !imageMatchesType(a.data, a.mime))) {
    return { ok: false, status: 400, error: "invalid_input", message: "That image couldn't be read." };
  }
  let conversation: ConversationSummary | null;
  if (body.conversationId) {
    conversation = await repo.get(userId, body.conversationId);
    if (!conversation)
      return { ok: false, status: 404, error: "not_found", message: "That conversation no longer exists." };
  } else {
    conversation = await repo.create(userId, titleFrom(body.content ?? ""), assistantId);
  }
  if (body.content) {
    const message = await repo.addMessage({ conversationId: conversation.id, role: "user", content: body.content });
    if (body.attachments?.length && attach) {
      await attach.files.add({ userId, conversationId: conversation.id, messageId: message.id }, body.attachments);
    }
  } else {
    const rows = await repo.messages(conversation.id);
    const last = rows.at(-1);
    if (last?.role === "assistant") await repo.deleteMessage(conversation.id, last.id);
  }
  const rows = await repo.messages(conversation.id);
  const files = attach
    ? await attach.files.forHistory(conversation.id, attach.sees ? recentUserMessages(rows) : [])
    : [];
  const history: ChatMessage[] = historyWithAttachments(rows, files, { sees: attach?.sees ?? false });
  if (history.at(-1)?.role !== "user") {
    return { ok: false, status: 400, error: "invalid_input", message: "There is no message to reply to." };
  }
  return { ok: true, conversation, history };
}

export type TrimmedReply =
  | { ok: true; message: Awaited<ReturnType<Repo["messages"]>>[number] }
  | { ok: false; status: 404 | 409; error: "not_found" | "no_reply" | "not_a_prefix"; message: string };

/**
 * Barge-in (S20): shortens the conversation's last reply to the part that was spoken, and marks it partial.
 * It can only shorten (the text must be the start of the stored reply), so a page can't rewrite history.
 * `no_reply` while the reply is still being saved (the last message is the user's): the page tries again.
 */
export async function trimLastReply(
  repo: Repo,
  userId: string,
  conversationId: string,
  keep: string,
): Promise<TrimmedReply> {
  const conversation = await repo.get(userId, conversationId);
  if (!conversation)
    return { ok: false, status: 404, error: "not_found", message: "That conversation no longer exists." };
  const last = (await repo.messages(conversation.id)).at(-1);
  if (last?.role !== "assistant") {
    return { ok: false, status: 409, error: "no_reply", message: "The reply hasn't been saved yet." };
  }
  if (!last.content.startsWith(keep)) {
    return { ok: false, status: 409, error: "not_a_prefix", message: "Only the start of the reply can be kept." };
  }
  const message = await repo.updateMessage(conversation.id, last.id, { content: keep, partial: true });
  return { ok: true, message: message ?? { ...last, content: keep, partial: true } };
}

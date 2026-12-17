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

type Row = Awaited<ReturnType<Repo["allMessages"]>>[number];

/**
 * The version group a new reply joins (S46): when the reply to the last message was regenerated, its earlier
 * versions are kept inactive after that message, and the new one is another version of the first.
 */
export function versionGroup(all: Row[]): string | null {
  let lastUser = -1;
  all.forEach((m, i) => {
    if (m.role === "user") lastUser = i;
  });
  if (lastUser < 0) return null;
  const earlier = all.slice(lastUser + 1).find((m) => m.role === "assistant" && !m.active);
  return earlier ? (earlier.versionOf ?? earlier.id) : null;
}

/** Every version of each regenerated reply, oldest first, keyed by any version's id (S46). */
export function versionsById(all: Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const m of all) {
    if (m.role !== "assistant") continue;
    const key = m.versionOf ?? m.id;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const byId = new Map<string, Row[]>();
  for (const versions of groups.values()) {
    if (versions.length < 2) continue;
    for (const v of versions) byId.set(v.id, versions);
  }
  return byId;
}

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
    // An edit (S46) replaces the user's message and everything after it.
    if (body.editOf) {
      const target = (await repo.messages(conversation.id)).find((m) => m.id === body.editOf && m.role === "user");
      if (!target) return { ok: false, status: 404, error: "not_found", message: "That message no longer exists." };
      await repo.truncateFrom(conversation.id, target.id);
    }
    const message = await repo.addMessage({ conversationId: conversation.id, role: "user", content: body.content });
    if (body.attachments?.length && attach) {
      await attach.files.add({ userId, conversationId: conversation.id, messageId: message.id }, body.attachments);
    }
  } else {
    let rows = await repo.messages(conversation.id);
    // Regenerating an earlier reply (S46) drops the turns after it first.
    if (body.replyId) {
      const at = rows.findIndex((m) => m.id === body.replyId && m.role === "assistant");
      if (at < 0) return { ok: false, status: 404, error: "not_found", message: "That reply no longer exists." };
      const next = rows[at + 1];
      if (next) {
        await repo.truncateFrom(conversation.id, next.id);
        rows = rows.slice(0, at + 1);
      }
    }
    // The reply being replaced is kept as an earlier version (S46), so the user can switch back to it.
    const last = rows.at(-1);
    if (last?.role === "assistant") await repo.deactivate(conversation.id, last.id);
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

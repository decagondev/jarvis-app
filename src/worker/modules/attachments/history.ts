// A conversation's history for the model, with its attachments (S44): text files fenced into their message,
// images on the last few user messages only (each image costs the model hundreds of tokens every turn), and
// none at all for a model that can't see.
import { fenceFile } from "../../../shared/attachments/attachments";
import type { ChatMessage } from "../../../shared/ports/chat";
import type { MessageRow } from "../conversations/conversations.repo";
import type { AttachmentRow } from "./attachments.repo";

/** Images are re-sent from this many of the latest user messages. */
export const IMAGE_TURNS = 3;

/** The latest user messages, whose images are sent again. */
export const recentUserMessages = (rows: Pick<MessageRow, "id" | "role">[]) =>
  rows
    .filter((m) => m.role === "user")
    .map((m) => m.id)
    .slice(-IMAGE_TURNS);

export function historyWithAttachments(
  rows: Pick<MessageRow, "id" | "role" | "content">[],
  files: Pick<AttachmentRow, "messageId" | "kind" | "name" | "mime" | "data">[],
  opts: { sees: boolean },
): ChatMessage[] {
  const recent = new Set(opts.sees ? recentUserMessages(rows) : []);
  const byMessage = new Map<string, typeof files>();
  for (const f of files) byMessage.set(f.messageId, [...(byMessage.get(f.messageId) ?? []), f]);
  return rows
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .map((m) => {
      const role = m.role as "user" | "assistant";
      const attached = role === "user" ? (byMessage.get(m.id) ?? []) : [];
      if (!attached.length) return { role, content: m.content };
      const parts = [m.content];
      for (const f of attached) if (f.kind === "text") parts.push(fenceFile(f.name, f.data));
      const images = attached.filter((f) => f.kind === "image");
      const sent = recent.has(m.id) ? images : [];
      for (const f of images) if (!sent.includes(f)) parts.push(`[An image the user attached earlier: ${f.name}]`);
      return {
        role,
        content: parts.join("\n\n"),
        ...(sent.length ? { images: sent.map((f) => ({ mime: f.mime, data: f.data })) } : {}),
      };
    });
}

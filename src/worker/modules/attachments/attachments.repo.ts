import { and, eq, inArray, or, sql } from "drizzle-orm";
import { type AttachmentInput, type AttachmentMeta, base64Bytes } from "../../../shared/attachments/attachments";
import { attachments } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

export type AttachmentRow = typeof attachments.$inferSelect;

const meta = (r: Pick<AttachmentRow, "id" | "kind" | "name" | "mime" | "size">): AttachmentMeta => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  mime: r.mime,
  size: r.size,
});

/** Attachments (S44). Reads by id are scoped by the owner's user id; the others need the conversation checked. */
export function attachmentsRepo(db: Db) {
  return {
    async add(owner: { userId: string; conversationId: string; messageId: string }, inputs: AttachmentInput[]) {
      if (!inputs.length) return;
      // One millisecond apart, so they read back in the order they were attached.
      const at = Date.now();
      await db
        .insert(attachments)
        .values(
          inputs.map((a, i) => ({
            id: newId(),
            ...owner,
            kind: a.kind,
            name: a.name,
            mime: a.kind === "image" ? a.mime : "text/plain",
            size: a.kind === "image" ? base64Bytes(a.data) : a.text.length,
            data: a.kind === "image" ? a.data : a.text,
            createdAt: new Date(at + i),
          })),
        )
        .run();
    },
    /** What each message carries, without the bytes. */
    async metaByMessage(conversationId: string): Promise<Map<string, AttachmentMeta[]>> {
      const rows = await db
        .select({
          id: attachments.id,
          messageId: attachments.messageId,
          kind: attachments.kind,
          name: attachments.name,
          mime: attachments.mime,
          size: attachments.size,
        })
        .from(attachments)
        .where(eq(attachments.conversationId, conversationId))
        .orderBy(attachments.createdAt, attachments.id)
        .all();
      const out = new Map<string, AttachmentMeta[]>();
      for (const r of rows) out.set(r.messageId, [...(out.get(r.messageId) ?? []), meta(r)]);
      return out;
    },
    /**
     * A conversation's attachments for the prompt: every text file's text, but image bytes only for the messages
     * in `imagesFor` (the others come back with empty data), so old images aren't read on every turn.
     */
    async forHistory(conversationId: string, imagesFor: string[]): Promise<AttachmentRow[]> {
      const withData = imagesFor.length
        ? or(eq(attachments.kind, "text"), inArray(attachments.messageId, imagesFor))
        : eq(attachments.kind, "text");
      return db
        .select({
          id: attachments.id,
          userId: attachments.userId,
          conversationId: attachments.conversationId,
          messageId: attachments.messageId,
          kind: attachments.kind,
          name: attachments.name,
          mime: attachments.mime,
          size: attachments.size,
          data: sql<string>`CASE WHEN ${withData} THEN ${attachments.data} ELSE '' END`,
          createdAt: attachments.createdAt,
        })
        .from(attachments)
        .where(eq(attachments.conversationId, conversationId))
        .orderBy(attachments.createdAt, attachments.id)
        .all();
    },
    count: async (messageId: string) =>
      (await db.select({ id: attachments.id }).from(attachments).where(eq(attachments.messageId, messageId)).all())
        .length,
    /** One attachment, only for its owner. */
    get: (userId: string, id: string) =>
      db
        .select()
        .from(attachments)
        .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
        .get(),
  };
}

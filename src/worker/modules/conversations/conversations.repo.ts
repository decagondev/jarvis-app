import { and, asc, desc, eq, exists, inArray, or, sql } from "drizzle-orm";
import { snippetFor } from "../../../shared/chat/library";
import type { ConversationSummary, StoredMessage } from "../../../shared/validators/conversations";
import { parseToolRuns } from "../../../shared/validators/tools";
import { conversations, messages } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

export type MessageRow = typeof messages.$inferSelect;
export type NewMessage = Omit<typeof messages.$inferInsert, "id" | "createdAt" | "active"> & { createdAt?: Date };

const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

type ConversationRow = typeof conversations.$inferSelect;

const summary = (r: ConversationRow): ConversationSummary => ({
  id: r.id,
  title: r.title,
  assistantId: r.assistantId,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime(),
  pinned: r.pinnedAt != null,
});

export const toStoredMessage = (m: MessageRow): StoredMessage => ({
  id: m.id,
  role: m.role === "assistant" ? "assistant" : "user",
  content: m.content,
  partial: m.partial,
  modelId: m.modelId,
  providerKind: m.providerKind,
  ttftMs: m.ttftMs,
  createdAt: m.createdAt.getTime(),
  ...(parseToolRuns(m.toolCallsJson) ? { tools: parseToolRuns(m.toolCallsJson) } : {}),
});

/** Conversations and their messages. Every conversation query is scoped by the owner's user id. */
export function conversationsRepo(db: Db) {
  const owned = (userId: string, id: string) => and(eq(conversations.id, id), eq(conversations.userId, userId));
  return {
    async list(userId: string, q?: string): Promise<ConversationSummary[]> {
      const pattern = q ? `%${escapeLike(q)}%` : null;
      const rows = await db
        .select()
        .from(conversations)
        .where(
          pattern
            ? and(
                eq(conversations.userId, userId),
                or(
                  sql`${conversations.title} LIKE ${pattern} ESCAPE '\\'`,
                  exists(
                    db
                      .select({ one: sql`1` })
                      .from(messages)
                      .where(
                        and(
                          eq(messages.conversationId, conversations.id),
                          eq(messages.active, true),
                          sql`${messages.content} LIKE ${pattern} ESCAPE '\\'`,
                        ),
                      ),
                  ),
                ),
              )
            : eq(conversations.userId, userId),
        )
        // Pinned first, most recently pinned on top (S45), then the most recently used.
        .orderBy(sql`${conversations.pinnedAt} IS NULL`, desc(conversations.pinnedAt), desc(conversations.updatedAt))
        .limit(200)
        .all();
      if (!pattern || !q || !rows.length) return rows.map(summary);
      // The first matching message in each of the caller's conversations; SQLite takes the bare columns
      // from the row min() picks.
      const found = await db
        .select({
          conversationId: messages.conversationId,
          id: messages.id,
          content: messages.content,
          first: sql`min(${messages.createdAt})`,
        })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .where(
          and(
            eq(conversations.userId, userId),
            inArray(messages.role, ["user", "assistant"]),
            eq(messages.active, true),
            sql`${messages.content} LIKE ${pattern} ESCAPE '\\'`,
          ),
        )
        .groupBy(messages.conversationId)
        .all();
      const matches = new Map(found.map((m) => [m.conversationId, snippetFor(m.id, m.content, q)]));
      return rows.map((row) => {
        const match = matches.get(row.id);
        return match ? { ...summary(row), match } : summary(row);
      });
    },
    get: async (userId: string, id: string) => {
      const row = await db.select().from(conversations).where(owned(userId, id)).get();
      return row ? summary(row) : null;
    },
    async create(userId: string, title: string, assistantId: string | null = null): Promise<ConversationSummary> {
      const now = new Date();
      const row = { id: newId(), userId, title, assistantId, createdAt: now, updatedAt: now };
      await db.insert(conversations).values(row).run();
      return summary({ ...row, titleCustom: false, pinnedAt: null });
    },
    /** Renames (which stops automatic titles) and pins or unpins. Pinning doesn't count as using it. */
    update: async (userId: string, id: string, change: { title?: string; pinned?: boolean }) => {
      const now = new Date();
      const row = await db
        .update(conversations)
        .set({
          ...(change.title !== undefined ? { title: change.title, titleCustom: true, updatedAt: now } : {}),
          ...(change.pinned !== undefined ? { pinnedAt: change.pinned ? now : null } : {}),
        })
        .where(owned(userId, id))
        .returning()
        .get();
      return row ? summary(row) : null;
    },
    /** An automatic title (S45), unless the user has named the conversation. Callers checked ownership. */
    autoTitle: (conversationId: string, title: string) =>
      db
        .update(conversations)
        .set({ title })
        .where(and(eq(conversations.id, conversationId), eq(conversations.titleCustom, false)))
        .run(),
    remove: async (userId: string, id: string) =>
      (await db.delete(conversations).where(owned(userId, id)).returning({ id: conversations.id }).all()).length > 0,
    /** The conversation's messages in order, without earlier versions of replies. Callers checked ownership. */
    messages: (conversationId: string) =>
      db
        .select()
        .from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.active, true)))
        .orderBy(asc(messages.createdAt), asc(sql`rowid`))
        .all(),
    /** Every message in order, earlier versions of replies included (S46). Callers checked ownership. */
    allMessages: (conversationId: string) =>
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt), asc(sql`rowid`))
        .all(),
    async addMessage(m: NewMessage): Promise<MessageRow> {
      const row = { versionOf: null, ...m, id: newId(), active: true, createdAt: m.createdAt ?? new Date() };
      await db.insert(messages).values(row).run();
      return row as MessageRow;
    },
    /** Keeps a reply as an earlier version while it's regenerated (S46). Callers checked ownership. */
    deactivate: (conversationId: string, id: string) =>
      db
        .update(messages)
        .set({ active: false })
        .where(and(eq(messages.id, id), eq(messages.conversationId, conversationId)))
        .run(),
    /**
     * Shows another version of a reply (S46): it becomes the active one and the rest of its versions are kept.
     * False when there's no such reply in the conversation. Callers checked ownership.
     */
    async activate(conversationId: string, id: string): Promise<MessageRow | null> {
      const row = await db
        .select()
        .from(messages)
        .where(and(eq(messages.id, id), eq(messages.conversationId, conversationId), eq(messages.role, "assistant")))
        .get();
      if (!row) return null;
      const group = row.versionOf ?? row.id;
      await db.batch([
        db
          .update(messages)
          .set({ active: false })
          .where(
            and(eq(messages.conversationId, conversationId), or(eq(messages.id, group), eq(messages.versionOf, group))),
          ),
        db.update(messages).set({ active: true }).where(eq(messages.id, row.id)),
      ]);
      return { ...row, active: true };
    },
    /**
     * Deletes a message and everything stored after it, earlier versions included (S46: an edit, or
     * regenerating a reply that has later turns). Callers checked ownership.
     */
    truncateFrom: (conversationId: string, id: string) =>
      db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            sql`rowid >= (SELECT rowid FROM ${messages} WHERE ${messages.id} = ${id} AND ${messages.conversationId} = ${conversationId})`,
          ),
        )
        .run(),
    /** Callers must have checked ownership of the conversation. */
    updateMessage: (conversationId: string, id: string, set: { content: string; partial: boolean }) =>
      db
        .update(messages)
        .set(set)
        .where(and(eq(messages.id, id), eq(messages.conversationId, conversationId)))
        .returning()
        .get(),
    touch: (conversationId: string, at = new Date()) =>
      db.update(conversations).set({ updatedAt: at }).where(eq(conversations.id, conversationId)).run(),
  };
}

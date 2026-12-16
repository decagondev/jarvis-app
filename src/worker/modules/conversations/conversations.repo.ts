import { and, asc, desc, eq, exists, or, sql } from "drizzle-orm";
import type { ConversationSummary, StoredMessage } from "../../../shared/validators/conversations";
import { parseToolRuns } from "../../../shared/validators/tools";
import { conversations, messages } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

export type MessageRow = typeof messages.$inferSelect;
export type NewMessage = Omit<typeof messages.$inferInsert, "id" | "createdAt"> & { createdAt?: Date };

const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

const summary = (r: typeof conversations.$inferSelect): ConversationSummary => ({
  id: r.id,
  title: r.title,
  assistantId: r.assistantId,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime(),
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
                          sql`${messages.content} LIKE ${pattern} ESCAPE '\\'`,
                        ),
                      ),
                  ),
                ),
              )
            : eq(conversations.userId, userId),
        )
        .orderBy(desc(conversations.updatedAt))
        .limit(200)
        .all();
      return rows.map(summary);
    },
    get: async (userId: string, id: string) => {
      const row = await db.select().from(conversations).where(owned(userId, id)).get();
      return row ? summary(row) : null;
    },
    async create(userId: string, title: string, assistantId: string | null = null): Promise<ConversationSummary> {
      const now = new Date();
      const row = { id: newId(), userId, title, assistantId, createdAt: now, updatedAt: now };
      await db.insert(conversations).values(row).run();
      return summary(row);
    },
    rename: async (userId: string, id: string, title: string) => {
      const row = await db
        .update(conversations)
        .set({ title, updatedAt: new Date() })
        .where(owned(userId, id))
        .returning()
        .get();
      return row ? summary(row) : null;
    },
    remove: async (userId: string, id: string) =>
      (await db.delete(conversations).where(owned(userId, id)).returning({ id: conversations.id }).all()).length > 0,
    /** Messages in order. Callers must have checked ownership of the conversation. */
    messages: (conversationId: string) =>
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt), asc(sql`rowid`))
        .all(),
    async addMessage(m: NewMessage): Promise<MessageRow> {
      const row = { ...m, id: newId(), createdAt: m.createdAt ?? new Date() };
      await db.insert(messages).values(row).run();
      return row as MessageRow;
    },
    /** Callers must have checked ownership of the conversation. */
    updateMessage: (conversationId: string, id: string, set: { content: string; partial: boolean }) =>
      db
        .update(messages)
        .set(set)
        .where(and(eq(messages.id, id), eq(messages.conversationId, conversationId)))
        .returning()
        .get(),
    deleteMessage: (conversationId: string, id: string) =>
      db
        .delete(messages)
        .where(and(eq(messages.id, id), eq(messages.conversationId, conversationId)))
        .run(),
    touch: (conversationId: string, at = new Date()) =>
      db.update(conversations).set({ updatedAt: at }).where(eq(conversations.id, conversationId)).run(),
  };
}

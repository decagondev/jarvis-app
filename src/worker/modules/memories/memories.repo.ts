import { and, count, desc, eq, isNull } from "drizzle-orm";
import { rankMemories } from "../../../shared/memory/relevance";
import { MAX_MEMORIES, type Memory, MemoryLimitError, type MemoryStore } from "../../../shared/ports/memory";
import { memories } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

type Row = typeof memories.$inferSelect;

export const toMemory = (r: Row): Memory => ({
  id: r.id,
  content: r.content,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime(),
});

/** A memory with the assistant it belongs to (null = shared), for the manager. */
export type MemoryView = Memory & { assistantId: string | null };

/**
 * The D1 memory store for one user and scope (S24): `scope` is null for shared memories or an assistant id for
 * its own. Every query is scoped by both, so one scope never reads or deletes another's memories.
 */
export function memoryStore(db: Db, userId: string, scope: string | null): MemoryStore {
  const inScope = () =>
    and(eq(memories.userId, userId), scope ? eq(memories.assistantId, scope) : isNull(memories.assistantId));
  const list = async () =>
    (await db.select().from(memories).where(inScope()).orderBy(desc(memories.updatedAt)).all()).map(toMemory);
  return {
    list,
    search: async (query, limit) => rankMemories(await list(), query, limit),
    async add(content) {
      const total = await db.select({ n: count() }).from(memories).where(eq(memories.userId, userId)).get();
      if ((total?.n ?? 0) >= MAX_MEMORIES) throw new MemoryLimitError("Memory is full.");
      const now = new Date();
      const row: Row = {
        id: newId(),
        userId,
        assistantId: scope,
        content: content.trim(),
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(memories).values(row).run();
      return toMemory(row);
    },
    async remove(id) {
      const gone = await db
        .delete(memories)
        .where(and(eq(memories.id, id), inScope()))
        .returning({ id: memories.id })
        .all();
      return gone.length > 0;
    },
  };
}

/** Every memory of the user, across scopes, for Settings → Memory. Owner-scoped. */
export function memoriesRepo(db: Db, userId: string) {
  const owned = (id: string) => and(eq(memories.id, id), eq(memories.userId, userId));
  return {
    all: async (): Promise<MemoryView[]> =>
      (await db.select().from(memories).where(eq(memories.userId, userId)).orderBy(desc(memories.updatedAt)).all()).map(
        (r) => ({ ...toMemory(r), assistantId: r.assistantId }),
      ),
    update: async (id: string, content: string) => {
      const row = await db
        .update(memories)
        .set({ content: content.trim(), updatedAt: new Date() })
        .where(owned(id))
        .returning()
        .get();
      return row ? { ...toMemory(row), assistantId: row.assistantId } : null;
    },
    remove: async (id: string) =>
      (await db.delete(memories).where(owned(id)).returning({ id: memories.id }).all()).length > 0,
    clear: async () =>
      (await db.delete(memories).where(eq(memories.userId, userId)).returning({ id: memories.id }).all()).length,
  };
}

/** The memory scope an assistant uses: its own id when it keeps its own memories, else shared (null). */
export const scopeOf = (a: { id: string; memoryScope: "shared" | "own" }) => (a.memoryScope === "own" ? a.id : null);

import { and, desc, eq } from "drizzle-orm";
import { providerConnections } from "../../db/schema";
import type { Db } from "../../types";

export type ConnectionRow = typeof providerConnections.$inferSelect;
export type NewConnectionRow = typeof providerConnections.$inferInsert;

/** Data access for provider connections. Every query is scoped by the owner's user id. */
export function connectionsRepo(db: Db) {
  const owned = (userId: string, id: string) =>
    and(eq(providerConnections.id, id), eq(providerConnections.userId, userId));
  return {
    list: (userId: string) =>
      db
        .select()
        .from(providerConnections)
        .where(eq(providerConnections.userId, userId))
        .orderBy(desc(providerConnections.createdAt))
        .all(),
    get: (userId: string, id: string) => db.select().from(providerConnections).where(owned(userId, id)).get(),
    insert: (row: NewConnectionRow) => db.insert(providerConnections).values(row).run(),
    update: (userId: string, id: string, patch: Partial<NewConnectionRow>) =>
      db.update(providerConnections).set(patch).where(owned(userId, id)).returning().get(),
    remove: async (userId: string, id: string) => {
      const rows = await db
        .delete(providerConnections)
        .where(owned(userId, id))
        .returning({ id: providerConnections.id })
        .all();
      return rows.length > 0;
    },
  };
}

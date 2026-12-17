import { and, desc, eq, gte, isNull } from "drizzle-orm";
import type { UsageEvent } from "../../../shared/usage/summary";
import { usageEvents } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

type Row = typeof usageEvents.$inferSelect;

export type NewUsage = Omit<Row, "id" | "userId" | "createdAt" | "firstAudioMs" | "attachments" | "action"> & {
  firstAudioMs?: number | null;
  attachments?: number | null;
  action?: Row["action"];
};

/** The most events a summary or export reads: years of personal use, and a bound on the work per request. */
export const USAGE_READ_LIMIT = 20_000;

const toEvent = (r: Row): UsageEvent => ({
  id: r.id,
  kind: r.kind,
  transport: r.transport,
  provider: r.provider,
  model: r.model,
  inputTokens: r.inputTokens,
  outputTokens: r.outputTokens,
  audioSeconds: r.audioSeconds,
  characters: r.characters,
  ttftMs: r.ttftMs,
  totalMs: r.totalMs,
  firstAudioMs: r.firstAudioMs,
  attachments: r.attachments,
  action: r.action,
  costUsd: r.costUsd,
  createdAt: r.createdAt.getTime(),
});

/** Usage events of one user (S26). Every query is scoped by the user. */
export function usageRepo(db: Db, userId: string) {
  return {
    async record(event: NewUsage, now = new Date()) {
      await db
        .insert(usageEvents)
        .values({ firstAudioMs: null, attachments: null, action: null, ...event, id: newId(), userId, createdAt: now })
        .run();
    },
    async since(from: Date): Promise<UsageEvent[]> {
      const rows = await db
        .select()
        .from(usageEvents)
        .where(and(eq(usageEvents.userId, userId), gte(usageEvents.createdAt, from)))
        .orderBy(desc(usageEvents.createdAt))
        .limit(USAGE_READ_LIMIT)
        .all();
      return rows.map(toEvent);
    },
    /**
     * Adds the time to first audio to the newest chat turn of a conversation that has none yet, if it happened
     * in the last `withinMs`. False when there is no such turn (another user's conversation included).
     */
    async setFirstAudio(conversationId: string, ms: number, now = new Date(), withinMs = 10 * 60_000) {
      const latest = await db
        .select({ id: usageEvents.id, firstAudioMs: usageEvents.firstAudioMs })
        .from(usageEvents)
        .where(
          and(
            eq(usageEvents.userId, userId),
            eq(usageEvents.conversationId, conversationId),
            eq(usageEvents.kind, "chat"),
            gte(usageEvents.createdAt, new Date(now.getTime() - withinMs)),
          ),
        )
        .orderBy(desc(usageEvents.createdAt))
        .limit(1)
        .get();
      if (!latest || latest.firstAudioMs !== null) return false;
      await db
        .update(usageEvents)
        .set({ firstAudioMs: ms })
        .where(and(eq(usageEvents.id, latest.id), eq(usageEvents.userId, userId), isNull(usageEvents.firstAudioMs)))
        .run();
      return true;
    },
  };
}

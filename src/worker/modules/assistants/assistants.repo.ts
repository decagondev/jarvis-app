import { and, asc, eq, sql } from "drizzle-orm";
import type { AssistantInput, AssistantUpdate, AssistantView } from "../../../shared/validators/assistants";
import { assistants } from "../../db/schema";
import { newId } from "../../lib/id";
import type { Db } from "../../types";

export type AssistantRow = typeof assistants.$inferSelect;

export const toAssistantView = (r: AssistantRow): AssistantView => ({
  id: r.id,
  name: r.name,
  systemPrompt: r.systemPrompt,
  temperature: r.temperature,
  connectionId: r.connectionId,
  modelId: r.connectionId ? r.modelId : null,
  sttEngine: r.sttEngine,
  sttConnectionId: r.sttConnectionId,
  ttsEngine: r.ttsEngine,
  ttsConnectionId: r.ttsConnectionId,
  ttsVoice: r.ttsVoice,
  wakeWord: r.wakeWord,
  tools: r.tools ? [...new Set(r.tools)] : null,
  memoryScope: r.memoryScope,
  voiceStyle: r.voiceStyle,
  speakLimit: r.speakLimit,
  speechRate: r.speechRate,
  fallbacks: r.fallbacks?.length ? r.fallbacks : null,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime(),
});

/** Assistant profiles. Every query is scoped by the owner's user id. */
export function assistantsRepo(db: Db) {
  const owned = (userId: string, id: string) => and(eq(assistants.id, id), eq(assistants.userId, userId));
  return {
    list: (userId: string) =>
      db
        .select()
        .from(assistants)
        .where(eq(assistants.userId, userId))
        .orderBy(asc(assistants.createdAt), asc(sql`rowid`))
        .all(),
    get: (userId: string, id: string) => db.select().from(assistants).where(owned(userId, id)).get(),
    async create(userId: string, input: AssistantInput): Promise<AssistantRow> {
      const now = new Date();
      const row: AssistantRow = {
        id: newId(),
        userId,
        name: input.name,
        systemPrompt: input.systemPrompt,
        temperature: input.temperature ?? null,
        connectionId: input.connectionId ?? null,
        modelId: input.connectionId ? (input.modelId ?? null) : null,
        sttEngine: input.sttEngine ?? null,
        sttConnectionId: input.sttConnectionId ?? null,
        ttsEngine: input.ttsEngine ?? null,
        ttsConnectionId: input.ttsConnectionId ?? null,
        ttsVoice: input.ttsVoice ?? null,
        wakeWord: input.wakeWord ?? null,
        tools: input.tools ?? null,
        memoryScope: input.memoryScope ?? "shared",
        voiceStyle: input.voiceStyle ?? "conversational",
        speakLimit: input.speakLimit ?? "30s",
        speechRate: input.speechRate ?? null,
        fallbacks: input.fallbacks?.length ? input.fallbacks : null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(assistants).values(row).run();
      return row;
    },
    update: (userId: string, id: string, patch: AssistantUpdate) =>
      db
        .update(assistants)
        .set({ ...patch, ...(patch.connectionId === null ? { modelId: null } : {}), updatedAt: new Date() })
        .where(owned(userId, id))
        .returning()
        .get(),
    remove: async (userId: string, id: string) =>
      (await db.delete(assistants).where(owned(userId, id)).returning({ id: assistants.id }).all()).length > 0,
  };
}

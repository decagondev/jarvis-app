import { and, eq } from "drizzle-orm";
import type { TokenPrice } from "../../../shared/usage/prices";
import { chatCost, sttCost, ttsCost } from "../../../shared/usage/prices";
import { models } from "../../db/schema";
import type { Db } from "../../types";
import { usageRepo } from "./usage.repo";

/** Usage is a record of what happened; failing to write it never fails the turn or the speech it describes. */
async function safely(write: () => Promise<void>) {
  try {
    await write();
  } catch (err) {
    console.error("usage: could not record an event", err instanceof Error ? err.message : "unknown error");
  }
}

/** A provider's own published price for a model, from the model list cache (OpenRouter publishes them). */
async function publishedPrice(db: Db, connectionId: string | null, model: string | null): Promise<TokenPrice | null> {
  if (!connectionId || !model) return null;
  const row = await db
    .select({ pricingJson: models.pricingJson })
    .from(models)
    .where(and(eq(models.connectionId, connectionId), eq(models.modelId, model)))
    .get();
  return row?.pricingJson ? (JSON.parse(row.pricingJson) as TokenPrice) : null;
}

export type ChatUsage = {
  transport: "server" | "browser";
  provider: string;
  model: string | null;
  connectionId: string | null;
  conversationId: string;
  inputTokens: number | null;
  outputTokens: number | null;
  ttftMs: number | null;
  totalMs: number | null;
  /** Images and files sent with the turn (S44). */
  attachments?: number;
  /** What made the turn (S46): a new message, an edit, or a regenerated reply. */
  action?: "send" | "edit" | "regenerate";
};

/** One chat turn (S26), with its estimated cost at today's price. */
export function recordChatUsage(db: Db, userId: string, u: ChatUsage) {
  return safely(async () => {
    const published = await publishedPrice(db, u.connectionId, u.model);
    await usageRepo(db, userId).record({
      kind: "chat",
      ...u,
      audioSeconds: null,
      characters: null,
      costUsd: chatCost(u.provider, u.model, { input: u.inputTokens, output: u.outputTokens }, published),
    });
  });
}

/** One server transcription (S26). */
export function recordSttUsage(db: Db, userId: string, engine: string, model: string | null, seconds: number | null) {
  return safely(() =>
    usageRepo(db, userId).record({
      kind: "stt",
      transport: "server",
      provider: engine,
      model,
      connectionId: null,
      conversationId: null,
      inputTokens: null,
      outputTokens: null,
      audioSeconds: seconds,
      characters: null,
      ttftMs: null,
      totalMs: null,
      costUsd: sttCost(engine, seconds),
    }),
  );
}

/** One server spoken reply or sentence (S26), with how long the provider took to start its audio (S43). */
export function recordTtsUsage(
  db: Db,
  userId: string,
  engine: string,
  model: string | null,
  characters: number,
  firstAudioMs: number | null = null,
) {
  return safely(() =>
    usageRepo(db, userId).record({
      kind: "tts",
      transport: "server",
      provider: engine,
      model,
      connectionId: null,
      conversationId: null,
      inputTokens: null,
      outputTokens: null,
      audioSeconds: null,
      characters,
      ttftMs: null,
      totalMs: null,
      firstAudioMs,
      costUsd: ttsCost(engine, characters),
    }),
  );
}

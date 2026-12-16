import { eq } from "drizzle-orm";
import type { ModelInfo } from "../../../shared/ports/models";
import { models } from "../../db/schema";
import type { Db } from "../../types";

/** The model cache. Callers must have checked that the connection belongs to the user. */
export function modelsRepo(db: Db) {
  return {
    async list(connectionId: string): Promise<{ models: ModelInfo[]; fetchedAt: number | null }> {
      const rows = await db.select().from(models).where(eq(models.connectionId, connectionId)).all();
      if (rows.length === 0) return { models: [], fetchedAt: null };
      return {
        fetchedAt: Math.min(...rows.map((r) => r.fetchedAt.getTime())),
        models: rows
          .map((r) => ({
            id: r.modelId,
            label: r.label,
            ...(r.contextWindow ? { contextWindow: r.contextWindow } : {}),
            ...(r.supportsTools !== null ? { supportsTools: r.supportsTools } : {}),
            ...(r.supportsVision !== null ? { supportsVision: r.supportsVision } : {}),
            ...(r.pricingJson ? { pricing: JSON.parse(r.pricingJson) as ModelInfo["pricing"] } : {}),
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      };
    },

    /** Replaces the cached list in one batch (all or nothing). */
    async replace(connectionId: string, list: ModelInfo[], fetchedAt: Date) {
      const seen = new Set<string>();
      const rows = list
        .filter((m) => !seen.has(m.id) && seen.add(m.id))
        .map((m) => ({
          connectionId,
          modelId: m.id.slice(0, 200),
          label: m.label.slice(0, 200),
          contextWindow: m.contextWindow ?? null,
          supportsTools: m.supportsTools ?? null,
          supportsVision: m.supportsVision ?? null,
          pricingJson: m.pricing ? JSON.stringify(m.pricing) : null,
          fetchedAt,
        }));
      const del = db.delete(models).where(eq(models.connectionId, connectionId));
      // D1 caps bound parameters per statement, so insert in chunks.
      const inserts = [];
      for (let i = 0; i < rows.length; i += 10) inserts.push(db.insert(models).values(rows.slice(i, i + 10)));
      await db.batch([del, ...inserts]);
    },
  };
}

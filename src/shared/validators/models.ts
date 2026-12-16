import type { CatalogErrorKind, ModelInfo } from "../ports/models";

/** `GET /api/connections/:id/models`: the cached (or freshly fetched) list and how fresh it is. */
export type ModelListResponse = {
  models: ModelInfo[];
  /** When the list was fetched from the provider (ms), or null if it never has been. */
  fetchedAt: number | null;
  /** Set when a refresh failed; `models` is then the older cached list (possibly empty). */
  error?: { kind: CatalogErrorKind; message: string };
};

export const MODEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

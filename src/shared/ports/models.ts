/** A model a connection offers, normalised across providers. Unknown capabilities are left out, not guessed. */
export type ModelInfo = {
  id: string;
  label: string;
  contextWindow?: number;
  supportsTools?: boolean;
  supportsVision?: boolean;
  /** USD per million tokens. */
  pricing?: { inputPerMTok: number; outputPerMTok: number };
};

export type CatalogErrorKind = "auth" | "upstream" | "network";

/** Why a model list could not be fetched. Never carries the key or the raw response. */
export class CatalogError extends Error {
  constructor(
    readonly kind: CatalogErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "CatalogError";
  }
}

/** Lists a connection's models (ARCHITECTURE.md §3). Throws {@link CatalogError}. */
export interface ModelCatalog {
  list(signal: AbortSignal): Promise<ModelInfo[]>;
}

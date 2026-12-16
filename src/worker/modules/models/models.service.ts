import { CatalogError } from "../../../shared/ports/models";
import { PROVIDER_KINDS, type ProviderKind } from "../../../shared/providers/presets";
import { MODEL_CACHE_TTL_MS, type ModelListResponse } from "../../../shared/validators/models";
import type { AdapterDeps, ProviderRegistry, ResolvedConnection } from "../../providers/registry";
import type { ConnectionRow } from "../connections/connections.repo";
import type { modelsRepo } from "./models.repo";

export type ModelsDeps = {
  repo: ReturnType<typeof modelsRepo>;
  providers: ProviderRegistry;
  adapterDeps: AdapterDeps;
  resolve: (row: ConnectionRow) => Promise<ResolvedConnection>;
  now?: () => number;
};

const MAX_MODELS = 2000;

/** Model discovery with a 24 h cache: serve the cache while fresh, refetch when stale or asked to. */
export function modelsService(deps: ModelsDeps) {
  const now = deps.now ?? Date.now;
  return {
    async list(row: ConnectionRow, opts: { refresh: boolean; signal: AbortSignal }): Promise<ModelListResponse> {
      const cached = await deps.repo.list(row.id);
      const fresh = cached.fetchedAt !== null && now() - cached.fetchedAt < MODEL_CACHE_TTL_MS;
      if (fresh && !opts.refresh) return cached;

      const kind = row.kind as ProviderKind;
      const preset = (PROVIDER_KINDS as readonly string[]).includes(kind) ? deps.providers.get(kind) : undefined;
      if (!preset?.createCatalog) return cached;
      try {
        const conn = await deps.resolve(row);
        const list = (await preset.createCatalog(conn, deps.adapterDeps).list(opts.signal)).slice(0, MAX_MODELS);
        const fetchedAt = new Date(now());
        await deps.repo.replace(row.id, list, fetchedAt);
        return deps.repo.list(row.id);
      } catch (err) {
        if (!(err instanceof CatalogError)) throw err;
        return { ...cached, error: { kind: err.kind, message: err.message } };
      }
    },
  };
}

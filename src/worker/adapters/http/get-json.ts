import { CatalogError } from "../../../shared/ports/models";
import type { FetchLike } from "./test-request";

export const CATALOG_TIMEOUT_MS = 15_000;
const MAX_BYTES = 5_000_000;

/** GETs JSON for a catalog: no redirects, a timeout and a size cap; failures become {@link CatalogError}s. */
export async function getJson(
  fetchImpl: FetchLike,
  url: string,
  headers: Headers,
  signal: AbortSignal,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(CATALOG_TIMEOUT_MS)]),
    });
  } catch {
    throw new CatalogError("network", "The provider could not be reached.");
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    throw new CatalogError("auth", "The provider rejected the API key.");
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new CatalogError("upstream", `The provider answered with HTTP ${res.status}.`);
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new CatalogError("upstream", "The model list was too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new CatalogError("upstream", "The provider sent a model list that is not JSON.");
  }
}

export const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : [];
export const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
export const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
};

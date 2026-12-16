import type { SealedSecret, SecretVault } from "../../../shared/ports/vault";
import { headersContext, keyContext, type StoredHeaders } from "../connections/connections.service";
import type { SealedRow, vaultRotationRepo } from "./vault-rotation.repo";

export type RotationDeps = {
  repo: ReturnType<typeof vaultRotationRepo>;
  vault: () => SecretVault;
  sealVersion: number;
};

const headersOf = (row: SealedRow): StoredHeaders | null => {
  if (!row.extraHeaders) return null;
  try {
    return JSON.parse(row.extraHeaders) as StoredHeaders;
  } catch {
    return null;
  }
};

/** The key versions a row's secrets are sealed with: its API key and its extra headers. */
function versionsOf(row: SealedRow): number[] {
  const out: number[] = [];
  if (row.keyCiphertext && row.keyVersion) out.push(row.keyVersion);
  const headers = headersOf(row);
  if (headers?.sealed) out.push(headers.sealed.keyVersion);
  return out;
}

const stale = (row: SealedRow, sealVersion: number) => versionsOf(row).some((v) => v !== sealVersion);

/** How many secrets are sealed with each key version, so the rotation script can tell when it is done. */
export async function vaultCounts(deps: Pick<RotationDeps, "repo">) {
  const counts: Record<string, number> = {};
  for (const row of await deps.repo.sealedRows())
    for (const v of versionsOf(row)) counts[String(v)] = (counts[String(v)] ?? 0) + 1;
  return counts;
}

/**
 * Re-seals up to `limit` connections whose key or headers are sealed with an older key, using the vault's
 * sealing key (S27). Each secret is opened and sealed again inside this call and never leaves it. A row that
 * won't open (its key version is no longer configured) is counted as unreadable and left alone.
 */
export async function resealStale(deps: RotationDeps, limit: number) {
  const rows = (await deps.repo.sealedRows()).filter((r) => stale(r, deps.sealVersion));
  const vault = deps.vault();
  let resealed = 0;
  let unreadable = 0;
  for (const row of rows.slice(0, limit)) {
    try {
      const patch: Partial<Omit<SealedRow, "id" | "userId">> = {};
      if (row.keyCiphertext && row.keyIv && row.keyVersion && row.keyVersion !== deps.sealVersion) {
        const ctx = keyContext(row.userId, row.id);
        const old: SealedSecret = { ciphertext: row.keyCiphertext, iv: row.keyIv, keyVersion: row.keyVersion };
        const next = await vault.seal(await vault.open(old, ctx), ctx);
        Object.assign(patch, { keyCiphertext: next.ciphertext, keyIv: next.iv, keyVersion: next.keyVersion });
      }
      const headers = headersOf(row);
      if (headers?.sealed && headers.sealed.keyVersion !== deps.sealVersion) {
        const ctx = headersContext(row.userId, row.id);
        const sealed = await vault.seal(await vault.open(headers.sealed, ctx), ctx);
        patch.extraHeaders = JSON.stringify({ names: headers.names, sealed } satisfies StoredHeaders);
      }
      await deps.repo.reseal(row.id, patch);
      resealed++;
    } catch {
      unreadable++;
    }
  }
  return { resealed, unreadable, remaining: rows.length - resealed };
}

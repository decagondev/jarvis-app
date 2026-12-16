import { eq } from "drizzle-orm";
import { providerConnections } from "../../db/schema";
import type { Db } from "../../types";

export type SealedRow = {
  id: string;
  userId: string;
  keyCiphertext: string | null;
  keyIv: string | null;
  keyVersion: number | null;
  extraHeaders: string | null;
};

/**
 * Cross-user access to sealed connection columns, for key rotation only (S27). Reached only through the
 * token-guarded admin route; never through a user's own request. Reads ciphertext, never plaintext.
 */
export function vaultRotationRepo(db: Db) {
  return {
    sealedRows: (): Promise<SealedRow[]> =>
      db
        .select({
          id: providerConnections.id,
          userId: providerConnections.userId,
          keyCiphertext: providerConnections.keyCiphertext,
          keyIv: providerConnections.keyIv,
          keyVersion: providerConnections.keyVersion,
          extraHeaders: providerConnections.extraHeaders,
        })
        .from(providerConnections)
        .all(),
    reseal: (id: string, patch: Partial<Omit<SealedRow, "id" | "userId">>) =>
      db.update(providerConnections).set(patch).where(eq(providerConnections.id, id)).run(),
  };
}

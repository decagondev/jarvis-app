/** A secret sealed by a {@link SecretVault}: everything needed to open it again, and nothing readable. */
export type SealedSecret = { ciphertext: string; iv: string; keyVersion: number };

/**
 * Encrypts secrets (API keys) at rest. `context` is bound to the ciphertext as additional authenticated
 * data, so a sealed value copied onto another row (another user or connection) will not open (ADR-0003).
 */
export interface SecretVault {
  seal(plaintext: string, context: string): Promise<SealedSecret>;
  open(sealed: SealedSecret, context: string): Promise<string>;
}

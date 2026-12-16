import type { SealedSecret, SecretVault } from "../../../shared/ports/vault";
import { base64ToBytes, bytesToBase64 } from "./base64";

export class VaultConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultConfigError";
  }
}

/** Raised when a sealed secret cannot be opened (wrong key, wrong context or tampered data). */
export class VaultOpenError extends Error {
  constructor() {
    super("The secret could not be decrypted");
    this.name = "VaultOpenError";
  }
}

const IV_BYTES = 12;
const enc = new TextEncoder();
const dec = new TextDecoder();

function decodeKey(b64: string, version: number): Uint8Array<ArrayBuffer> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = base64ToBytes(b64.trim());
  } catch {
    throw new VaultConfigError(`Vault key v${version} is not valid base64`);
  }
  if (raw.length !== 32) throw new VaultConfigError(`Vault key v${version} must be 32 bytes, got ${raw.length}`);
  return raw;
}

/**
 * AES-256-GCM vault on WebCrypto (ADR-0003). A fresh random 12-byte IV per seal; the key version is
 * stored with each secret so keys can be rotated; `context` is authenticated but not stored.
 * Build one per request from the Worker's secrets; never at module scope.
 */
export function createAesGcmVault(opts: { keys: Record<number, string>; currentVersion: number }): SecretVault {
  const rawKeys = new Map<number, Uint8Array<ArrayBuffer>>();
  for (const [v, b64] of Object.entries(opts.keys)) rawKeys.set(Number(v), decodeKey(b64, Number(v)));
  if (!rawKeys.has(opts.currentVersion)) throw new VaultConfigError(`No vault key for v${opts.currentVersion}`);

  const imported = new Map<number, Promise<CryptoKey>>();
  const keyFor = (version: number) => {
    const raw = rawKeys.get(version);
    if (!raw) throw new VaultOpenError();
    let key = imported.get(version);
    if (!key) {
      key = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      imported.set(version, key);
    }
    return key;
  };

  return {
    async seal(plaintext, context) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const ct = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: enc.encode(context) },
        await keyFor(opts.currentVersion),
        enc.encode(plaintext),
      );
      return { ciphertext: bytesToBase64(new Uint8Array(ct)), iv: bytesToBase64(iv), keyVersion: opts.currentVersion };
    },
    async open(sealed: SealedSecret, context) {
      try {
        const pt = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: base64ToBytes(sealed.iv), additionalData: enc.encode(context) },
          await keyFor(sealed.keyVersion),
          base64ToBytes(sealed.ciphertext),
        );
        return dec.decode(pt);
      } catch {
        throw new VaultOpenError();
      }
    },
  };
}

/** The vault from the Worker's secrets: `VAULT_KEY` is the current key (version 1 unless `VAULT_KEY_VERSION`). */
export function vaultFromEnv(env: { VAULT_KEY?: string; VAULT_KEY_VERSION?: string }): SecretVault {
  if (!env.VAULT_KEY) throw new VaultConfigError("VAULT_KEY is not set");
  const currentVersion = Number(env.VAULT_KEY_VERSION ?? "1");
  if (!Number.isInteger(currentVersion) || currentVersion < 1)
    throw new VaultConfigError("VAULT_KEY_VERSION is invalid");
  return createAesGcmVault({ keys: { [currentVersion]: env.VAULT_KEY }, currentVersion });
}

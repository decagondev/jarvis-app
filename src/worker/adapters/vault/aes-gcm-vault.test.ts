import { describe, expect, it } from "vitest";
import { createAesGcmVault, VaultConfigError, VaultOpenError, vaultFromEnv, vaultVersions } from "./aes-gcm-vault";
import { base64ToBytes, bytesToBase64 } from "./base64";

const key = (fill: number) => bytesToBase64(new Uint8Array(32).fill(fill));
const KEY_A = key(1);
const KEY_B = key(2);
const SECRET = "sk-proj-super-secret-value-1234";

describe("AES-256-GCM vault (S06)", () => {
  it("round-trips a secret and never stores the plaintext", async () => {
    const vault = createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 });
    const sealed = await vault.seal(SECRET, "user:u1/conn:c1");
    expect(sealed.keyVersion).toBe(1);
    expect(JSON.stringify(sealed)).not.toContain(SECRET);
    expect(base64ToBytes(sealed.iv)).toHaveLength(12);
    expect(await vault.open(sealed, "user:u1/conn:c1")).toBe(SECRET);
  });

  it("uses a fresh IV for every seal", async () => {
    const vault = createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 });
    const a = await vault.seal(SECRET, "ctx");
    const b = await vault.seal(SECRET, "ctx");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("refuses to open under a different context (a secret copied to another row)", async () => {
    const vault = createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 });
    const sealed = await vault.seal(SECRET, "user:u1/conn:c1");
    await expect(vault.open(sealed, "user:u2/conn:c1")).rejects.toBeInstanceOf(VaultOpenError);
  });

  it("refuses tampered ciphertext", async () => {
    const vault = createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 });
    const sealed = await vault.seal(SECRET, "ctx");
    const bytes = base64ToBytes(sealed.ciphertext);
    bytes[0] ^= 0xff;
    await expect(vault.open({ ...sealed, ciphertext: bytesToBase64(bytes) }, "ctx")).rejects.toBeInstanceOf(
      VaultOpenError,
    );
  });

  it("refuses a different key", async () => {
    const sealed = await createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 }).seal(SECRET, "ctx");
    const other = createAesGcmVault({ keys: { 1: KEY_B }, currentVersion: 1 });
    await expect(other.open(sealed, "ctx")).rejects.toBeInstanceOf(VaultOpenError);
  });

  it("opens older secrets by their key version after rotation", async () => {
    const sealed = await createAesGcmVault({ keys: { 1: KEY_A }, currentVersion: 1 }).seal(SECRET, "ctx");
    const rotated = createAesGcmVault({ keys: { 1: KEY_A, 2: KEY_B }, currentVersion: 2 });
    expect(await rotated.open(sealed, "ctx")).toBe(SECRET);
    expect((await rotated.seal(SECRET, "ctx")).keyVersion).toBe(2);
  });

  it("rejects missing, malformed and wrong-length keys", () => {
    expect(() => vaultFromEnv({})).toThrow(VaultConfigError);
    expect(() => vaultFromEnv({ VAULT_KEY: "not base64!!" })).toThrow(VaultConfigError);
    expect(() => vaultFromEnv({ VAULT_KEY: bytesToBase64(new Uint8Array(16)) })).toThrow(/32 bytes/);
    expect(() => vaultFromEnv({ VAULT_KEY: KEY_A })).not.toThrow();
  });
});

describe("rotation keys (S27)", () => {
  it("seals with VAULT_KEY_NEXT while still opening what VAULT_KEY sealed", async () => {
    const old = vaultFromEnv({ VAULT_KEY: KEY_A });
    const sealed = await old.seal("sk-old", "ctx");
    const rotating = vaultFromEnv({ VAULT_KEY: KEY_A, VAULT_KEY_NEXT: KEY_B });
    expect(await rotating.open(sealed, "ctx")).toBe("sk-old");
    const fresh = await rotating.seal("sk-new", "ctx");
    expect(fresh.keyVersion).toBe(2);
    const after = vaultFromEnv({ VAULT_KEY: KEY_B, VAULT_KEY_VERSION: "2" });
    expect(await after.open(fresh, "ctx")).toBe("sk-new");
    await expect(after.open(sealed, "ctx")).rejects.toThrow(VaultOpenError);
  });

  it("checks the versions make sense", () => {
    expect(vaultVersions({ VAULT_KEY: KEY_A })).toEqual({ currentVersion: 1, nextVersion: null });
    expect(vaultVersions({ VAULT_KEY: KEY_A, VAULT_KEY_VERSION: "3", VAULT_KEY_NEXT: KEY_B })).toEqual({
      currentVersion: 3,
      nextVersion: 4,
    });
    expect(() =>
      vaultVersions({ VAULT_KEY: KEY_A, VAULT_KEY_VERSION: "3", VAULT_KEY_NEXT: KEY_B, VAULT_KEY_NEXT_VERSION: "2" }),
    ).toThrow(/newer/);
    expect(() => vaultVersions({ VAULT_KEY: KEY_A, VAULT_KEY_NEXT: KEY_B, VAULT_KEY_NEXT_VERSION: "1" })).toThrow(
      /differ/,
    );
    expect(vaultVersions({ VAULT_KEY: KEY_B, VAULT_KEY_NEXT: KEY_B, VAULT_KEY_NEXT_VERSION: "1" }).nextVersion).toBe(1);
    expect(() => vaultVersions({ VAULT_KEY: KEY_A, VAULT_KEY_NEXT: KEY_B, VAULT_KEY_NEXT_VERSION: "x" })).toThrow(
      VaultConfigError,
    );
  });
});

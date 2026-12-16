import { Hono, type MiddlewareHandler } from "hono";
import { VaultConfigError, vaultVersions } from "../../adapters/vault/aes-gcm-vault";
import type { AppEnv } from "../../types";
import { vaultRotationRepo } from "./vault-rotation.repo";
import { resealStale, vaultCounts } from "./vault-rotation.service";

const enc = new TextEncoder();

/** Compares two strings in time that doesn't depend on where they differ, by comparing their SHA-256 digests. */
export async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const ax = new Uint8Array(x);
  const by = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ by[i];
  return diff === 0;
}

/**
 * Admin routes exist only while `VAULT_ROTATE_TOKEN` is set (S27: `pnpm vault:rotate` sets it for the length
 * of a rotation, then deletes it). Without it they are a plain 404; with it, they need the token as a bearer.
 */
const requireRotateToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = c.env.VAULT_ROTATE_TOKEN;
  if (!token || token.length < 32) return c.json({ error: "not_found" as const }, 404);
  const given = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
  if (!(await sameSecret(given, token))) return c.json({ error: "unauthorized" as const }, 401);
  await next();
};

const MAX_BATCH = 100;

export const adminRoutes = new Hono<AppEnv>()
  .use("*", requireRotateToken)
  .get("/vault", async (c) => {
    try {
      const versions = vaultVersions(c.env);
      const counts = await vaultCounts({ repo: vaultRotationRepo(c.get("db")) });
      return c.json({ ...versions, counts });
    } catch (e) {
      if (e instanceof VaultConfigError)
        return c.json({ error: "vault_not_configured" as const, message: e.message }, 503);
      throw e;
    }
  })
  .post("/vault/rotate", async (c) => {
    let versions: ReturnType<typeof vaultVersions>;
    try {
      versions = vaultVersions(c.env);
    } catch (e) {
      if (e instanceof VaultConfigError)
        return c.json({ error: "vault_not_configured" as const, message: e.message }, 503);
      throw e;
    }
    if (versions.nextVersion === null)
      return c.json({ error: "no_next_key" as const, message: "Set VAULT_KEY_NEXT before re-sealing." }, 409);
    const limit = Math.min(MAX_BATCH, Math.max(1, Number(c.req.query("limit") ?? 50) || 50));
    const result = await resealStale(
      { repo: vaultRotationRepo(c.get("db")), vault: c.get("container").vault, sealVersion: versions.nextVersion },
      limit,
    );
    return c.json({ sealVersion: versions.nextVersion, ...result });
  });

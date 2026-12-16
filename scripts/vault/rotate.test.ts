import { describe, expect, it } from "vitest";
import { rotate, until } from "./rotate.mjs";

/** A fake Worker: secrets set by `bulk`, and the admin endpoint answering from them. */
function fakeWorker(rows: number[], opts: { stuck?: boolean; half?: boolean } = {}) {
  const secrets: Record<string, string> = { VAULT_KEY: "old", ...(opts.half ? { VAULT_KEY_NEXT: "x" } : {}) };
  const calls: Record<string, string | null>[] = [];
  const versions = () => ({
    currentVersion: Number(secrets.VAULT_KEY_VERSION ?? 1),
    nextVersion: secrets.VAULT_KEY_NEXT ? Number(secrets.VAULT_KEY_NEXT_VERSION ?? 2) : null,
  });
  const counts = () => {
    const c: Record<string, number> = {};
    for (const v of rows) c[v] = (c[v] ?? 0) + 1;
    return c;
  };
  return {
    secrets,
    calls,
    bulk: async (s: Record<string, string | null>) => {
      calls.push(s);
      for (const [k, v] of Object.entries(s)) {
        if (v === null) delete secrets[k];
        else secrets[k] = v;
      }
    },
    api: async (path: string, _method: string, token: string) => {
      if (!secrets.VAULT_ROTATE_TOKEN) return { status: 404, body: {} };
      if (token !== secrets.VAULT_ROTATE_TOKEN) return { status: 401, body: {} };
      if (path === "/api/admin/vault") return { status: 200, body: { ...versions(), counts: counts() } };
      const seal = versions().nextVersion as number;
      const stale = rows.map((v, i) => [v, i]).filter(([v]) => v !== seal);
      if (opts.stuck) return { status: 200, body: { resealed: 0, unreadable: stale.length, remaining: stale.length } };
      for (const [, i] of stale.slice(0, 2)) rows[i] = seal;
      const remaining = rows.filter((v) => v !== seal).length;
      return { status: 200, body: { resealed: Math.min(2, stale.length), unreadable: 0, remaining } };
    },
  };
}

const run = (w: ReturnType<typeof fakeWorker>, extra: Record<string, unknown> = {}) => {
  const lines: string[] = [];
  const p = rotate({
    bulk: w.bulk,
    api: w.api,
    newKey: () => "NEWKEY-SECRET",
    newToken: () => "TOKEN-SECRET",
    log: (l: string) => lines.push(l),
    pause: async () => {},
    ...extra,
  });
  return { p, lines };
};

describe("vault:rotate (S27)", () => {
  it("rotates to the next version, swaps in one step and removes every temporary secret", async () => {
    const w = fakeWorker([1, 1, 1, 1, 1]);
    const { p, lines } = run(w);
    expect(await p).toEqual({ from: 1, to: 2 });
    expect(w.secrets).toEqual({ VAULT_KEY: "NEWKEY-SECRET", VAULT_KEY_VERSION: "2" });
    expect(w.calls.at(-2)).toEqual({
      VAULT_KEY: "NEWKEY-SECRET",
      VAULT_KEY_VERSION: "2",
      VAULT_KEY_NEXT: null,
      VAULT_KEY_NEXT_VERSION: null,
    });
    // Nothing secret is ever logged.
    expect(lines.join("\n")).not.toMatch(/SECRET/);
  });

  it("saves the new key only when asked", async () => {
    const saved: string[] = [];
    const w = fakeWorker([1]);
    await run(w, { saveKey: (k: string) => saved.push(k) }).p;
    expect(saved).toEqual(["NEWKEY-SECRET"]);
  });

  it("refuses to start over a half-done rotation", async () => {
    const w = fakeWorker([1], { half: true });
    await expect(run(w).p).rejects.toThrow(/half done/);
    expect(w.secrets.VAULT_KEY).toBe("old");
  });

  it("stops with both keys loaded when secrets won't re-seal", async () => {
    const w = fakeWorker([1, 1], { stuck: true });
    await expect(run(w).p).rejects.toThrow(/can't be opened/);
    expect(w.secrets).toMatchObject({ VAULT_KEY: "old", VAULT_KEY_NEXT: "NEWKEY-SECRET" });
  });

  it("waits for a value, giving up after enough tries", async () => {
    let n = 0;
    expect(await until(async () => (++n > 2 ? "ok" : null), "x", { pause: async () => {} })).toBe("ok");
    await expect(until(async () => null, "the thing", { tries: 2, pause: async () => {} })).rejects.toThrow(
      "Timed out waiting for the thing",
    );
  });
});

// `pnpm vault:rotate -- --url https://<app> [--save-key <path>]`: rotates the production VAULT_KEY (S27).
//   1. sets a one-off VAULT_ROTATE_TOKEN, which opens /api/admin/vault for this run only
//   2. sets VAULT_KEY_NEXT (a fresh random key) as the next version: it seals, and both keys open
//   3. re-seals every connection's key and headers with it, in batches, until none use the old key
//   4. swaps in one step: VAULT_KEY = the new key at the new version, VAULT_KEY_NEXT removed
//   5. removes the token
// Keys and the token go to wrangler on stdin and are never printed. Nobody keeps a copy of the new key unless
// --save-key writes it to a file for the owner. If a step fails, the Worker keeps both keys, so nothing breaks;
// run it again after fixing the cause (it refuses to start while a rotation is half done).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const DEFAULT_URL = "https://jarvis.tomtarpeydev.workers.dev";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Polls `check` until it returns a truthy value, or throws after `tries`. */
export async function until(check, what, { tries = 30, waitMs = 2_000, pause = sleep } = {}) {
  for (let i = 0; i < tries; i++) {
    const v = await check().catch(() => null);
    if (v) return v;
    await pause(waitMs);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/**
 * The rotation itself, with its side effects passed in:
 * `bulk(secrets)` sets (or, with null, deletes) Worker secrets in one deployment; `api(path, method, token)`
 * calls the app and returns { status, body }; `newKey()` and `newToken()` make random values.
 */
export async function rotate({ bulk, api, newKey, newToken, saveKey, log = console.log, pause = sleep }) {
  const token = newToken();
  const opts = { pause };
  log("1/5 Opening the rotation endpoint for this run…");
  await bulk({ VAULT_ROTATE_TOKEN: token });
  const before = await until(
    async () => {
      const r = await api("/api/admin/vault", "GET", token);
      return r.status === 200 ? r.body : null;
    },
    "the rotation endpoint",
    opts,
  );
  if (before.nextVersion !== null) {
    throw new Error(
      `A rotation is already half done (VAULT_KEY_NEXT is set as v${before.nextVersion}). Finish or undo it by hand: see docs/DEPLOYMENT.md.`,
    );
  }
  const current = before.currentVersion;
  const next = current + 1;
  log(`   Key v${current} seals ${Object.values(before.counts).reduce((a, b) => a + b, 0)} secret(s).`);

  const key = newKey();
  if (saveKey) {
    saveKey(key);
    log("   Saved the new key where you asked.");
  }
  log(`2/5 Adding the new key as v${next}…`);
  await bulk({ VAULT_KEY_NEXT: key, VAULT_KEY_NEXT_VERSION: String(next) });
  await until(
    async () => {
      const r = await api("/api/admin/vault", "GET", token);
      return r.status === 200 && r.body.nextVersion === next;
    },
    `the Worker to load key v${next}`,
    opts,
  );

  log("3/5 Re-sealing secrets with the new key…");
  for (;;) {
    const r = await api("/api/admin/vault/rotate?limit=50", "POST", token);
    if (r.status !== 200) throw new Error(`Re-sealing failed (${r.status}). Both keys stay loaded; nothing is broken.`);
    log(`   re-sealed ${r.body.resealed}, ${r.body.remaining} to go`);
    if (r.body.remaining === 0) break;
    if (r.body.resealed === 0)
      throw new Error(
        `${r.body.unreadable} secret(s) can't be opened with either key. Both keys stay loaded; see docs/DEPLOYMENT.md.`,
      );
  }
  const counted = await api("/api/admin/vault", "GET", token);
  const left = Object.entries(counted.body.counts ?? {}).filter(([v]) => Number(v) !== next);
  if (left.length) throw new Error(`Secrets still sealed with old keys: ${JSON.stringify(Object.fromEntries(left))}`);

  log(`4/5 Making v${next} the only key…`);
  await bulk({
    VAULT_KEY: key,
    VAULT_KEY_VERSION: String(next),
    VAULT_KEY_NEXT: null,
    VAULT_KEY_NEXT_VERSION: null,
  });
  await until(
    async () => {
      const r = await api("/api/admin/vault", "GET", token);
      return r.status === 200 && r.body.currentVersion === next && r.body.nextVersion === null;
    },
    `the Worker to use only key v${next}`,
    opts,
  );

  log("5/5 Closing the rotation endpoint…");
  await bulk({ VAULT_ROTATE_TOKEN: null });
  log(`Done: every secret is sealed with key v${next}, and the old key is gone.`);
  return { from: current, to: next };
}

function parseArgs(argv) {
  const out = { url: DEFAULT_URL, saveKey: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--url") out.url = argv[++i];
    else if (argv[i] === "--save-key") out.saveKey = argv[++i];
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = new URL(args.url).origin;
  const bulk = async (secrets) => {
    const res = spawnSync("npx", ["wrangler", "secret", "bulk"], {
      input: JSON.stringify(secrets),
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (res.status !== 0) throw new Error(`wrangler secret bulk failed for ${Object.keys(secrets).join(", ")}`);
  };
  const api = async (path, method, token) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  await rotate({
    bulk,
    api,
    newKey: () => randomBytes(32).toString("base64"),
    newToken: () => randomBytes(32).toString("base64url"),
    saveKey: args.saveKey ? (key) => writeFileSync(args.saveKey, `${key}\n`, { mode: 0o600, flag: "wx" }) : null,
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`vault:rotate stopped: ${e.message}`);
    process.exit(1);
  });
}

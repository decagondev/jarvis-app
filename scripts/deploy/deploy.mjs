// `pnpm deploy`: one command from a clean checkout to a verified live Worker.
//   1. make sure the remote D1 database exists (create it on first deploy) and wrangler.jsonc names it
//   2. build (typecheck + Vite)
//   3. apply pending D1 migrations to the remote database
//   4. wrangler deploy, then run the smoke test against the deployed URL
// Extra arguments go to `wrangler deploy` (e.g. `pnpm deploy -- --dry-run`, which skips migrations and smoke).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkHealth } from "../smoke/health.mjs";

const DB_NAME = "jarvis-db";
const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

export const isPlaceholderId = (id) => !id || id === PLACEHOLDER;

export function findDatabaseId(list, name) {
  return list.find((d) => d.name === name)?.uuid ?? null;
}

const blockRe = (name) =>
  new RegExp(
    `("database_name"\\s*:\\s*"${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[\\s\\S]*?"database_id"\\s*:\\s*")([^"]*)(")`,
  );

export function readDatabaseId(jsonc, name) {
  return blockRe(name).exec(jsonc)?.[2] ?? null;
}

/** Rewrites only the database_id of the named D1 block, keeping comments and formatting. */
export function setDatabaseId(jsonc, name, id) {
  if (!blockRe(name).test(jsonc)) throw new Error(`wrangler.jsonc has no d1_databases entry named "${name}"`);
  return jsonc.replace(blockRe(name), `$1${id}$3`);
}

export function parseDeployUrl(output) {
  return /https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(output)?.[0] ?? null;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const wranglerJs = path.join(root, "node_modules/wrangler/bin/wrangler.js");
  const env = { ...process.env, WRANGLER_HIDE_BANNER: "true" };
  // Run Wrangler through Node directly: spawning corepack/pnpm shims on Windows can fail silently.
  const wrangler = (args, opts = {}) =>
    spawnSync(process.execPath, [wranglerJs, ...args], { cwd: root, env, encoding: "utf8", ...opts });
  const fail = (msg) => {
    console.error(`\n[deploy] ${msg}`);
    process.exit(1);
  };

  const extra = process.argv.slice(2).filter((a) => a !== "--");
  const dryRun = extra.includes("--dry-run");
  const configPath = path.join(root, "wrangler.jsonc");
  let jsonc = readFileSync(configPath, "utf8");

  if (!dryRun && isPlaceholderId(readDatabaseId(jsonc, DB_NAME))) {
    console.log(`[deploy] Resolving the remote D1 database "${DB_NAME}"…`);
    const list = () => {
      const r = wrangler(["d1", "list", "--json"]);
      if (r.status !== 0) fail(`wrangler d1 list failed (are you logged in? run \`wrangler login\`):\n${r.stderr}`);
      return JSON.parse(r.stdout);
    };
    let id = findDatabaseId(list(), DB_NAME);
    if (!id) {
      console.log(`[deploy] Creating D1 database "${DB_NAME}"…`);
      const created = wrangler(["d1", "create", DB_NAME], { stdio: ["ignore", "inherit", "inherit"] });
      if (created.status !== 0) fail("wrangler d1 create failed");
      id = findDatabaseId(list(), DB_NAME);
      if (!id) fail(`"${DB_NAME}" was created but is not listed yet; run the deploy again`);
    }
    jsonc = setDatabaseId(jsonc, DB_NAME, id);
    writeFileSync(configPath, jsonc);
    console.log(`[deploy] wrangler.jsonc now points at ${DB_NAME} (${id}). Commit this change.`);
  }

  console.log("[deploy] Building…");
  // One command string (no argument array) so Windows resolves npm.cmd without Node's DEP0190 warning.
  const build = spawnSync("npm run --silent build", { cwd: root, stdio: "inherit", shell: true });
  if (build.status !== 0) fail("build failed");

  if (!dryRun) {
    console.log("[deploy] Applying D1 migrations to the remote database…");
    const migrate = wrangler(["d1", "migrations", "apply", DB_NAME, "--remote"], {
      stdio: "inherit",
      env: { ...env, CI: "true" },
    });
    if (migrate.status !== 0) fail("remote migrations failed; nothing was deployed");
  }

  console.log("[deploy] Deploying the Worker…");
  const deploy = wrangler(["deploy", ...extra], { stdio: ["ignore", "pipe", "inherit"] });
  process.stdout.write(deploy.stdout ?? "");
  if (deploy.status !== 0) fail("wrangler deploy failed");
  if (dryRun) return;

  const url = parseDeployUrl(deploy.stdout ?? "");
  if (!url)
    fail("deployed, but could not find the workers.dev URL in Wrangler's output; run `pnpm smoke -- --url <url>`");
  return checkHealth(url).then((r) => {
    if (!r.ok) fail(`deployed to ${url} but the smoke test failed: ${r.reason}`);
    console.log(`\n[deploy] LIVE and healthy: ${url}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

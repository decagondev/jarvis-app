// `pnpm smoke [-- --url https://…]`: checks that a running Jarvis Worker (local dev by default, or the
// live deployment) answers /api/health with ok + connected. Exits non-zero with the reason otherwise.
import path from "node:path";
import { fileURLToPath } from "node:url";

export function parseSmokeArgs(argv) {
  let url = "http://localhost:5173";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url") url = argv[++i] ?? url;
    else if (a.startsWith("--url=")) url = a.slice(6);
  }
  return { url };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One health probe with retries on network errors only; HTTP answers are final. */
export async function checkHealth(
  baseUrl,
  { fetchImpl = fetch, retries = 5, delayMs = 2000, timeoutMs = 10_000 } = {},
) {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/health`;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
      });
      if (!(res.headers.get("content-type") ?? "").includes("application/json")) {
        return {
          ok: false,
          url,
          reason: `expected JSON from ${url}, got ${res.status} ${res.headers.get("content-type")}`,
        };
      }
      const body = await res.json();
      if (res.status === 200 && body.status === "ok" && body.db === "connected") return { ok: true, url, body };
      return { ok: false, url, reason: `${res.status} ${JSON.stringify(body)}` };
    } catch (err) {
      lastError = err;
      if (attempt < retries) await sleep(delayMs);
    }
  }
  return { ok: false, url, reason: `could not reach ${url}: ${lastError?.message ?? lastError}` };
}

async function main() {
  const { url } = parseSmokeArgs(process.argv.slice(2));
  const result = await checkHealth(url);
  if (result.ok) {
    console.log(`[smoke] PASS ${result.url} → ${JSON.stringify(result.body)}`);
  } else {
    console.error(`[smoke] FAIL ${result.reason}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

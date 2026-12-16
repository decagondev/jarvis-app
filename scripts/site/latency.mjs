// `pnpm site:latency -- <usage.csv> [--source "..."]`: turns a usage CSV export (Settings → Usage → Export CSV)
// into site/data/latency.json for the site's latency page (S35). Only chat turns' times are kept: no costs,
// no conversation ids, no account details.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { latencySnapshot } from "./showcase.mjs";

const [file, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
if (!file) {
  console.error('Usage: pnpm site:latency -- <usage.csv> [--source "where the numbers came from"]');
  process.exit(1);
}
const source = rest.includes("--source")
  ? rest[rest.indexOf("--source") + 1]
  : "From the owner's own usage on the live app, exported from Settings → Usage.";
const snapshot = latencySnapshot(readFileSync(resolve(file), "utf8"), {
  source,
  date: new Date().toISOString().slice(0, 10),
});
writeFileSync(resolve(import.meta.dirname, "../../site/data/latency.json"), `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(
  `site/data/latency.json: ${snapshot.turns} chat turns across ${snapshot.rows.length} provider/model pairs.`,
);

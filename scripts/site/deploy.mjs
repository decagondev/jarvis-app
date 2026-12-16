// `pnpm site:deploy`: builds the site and publishes it as the `jarvis-site` Worker (static assets only).
//
// Publishing is gated on the owner. This script refuses to run without an explicit approval flag, and
// CI only deploys when the repository variable SITE_DEPLOY_ENABLED is "true" (.github/workflows/site.yml).
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const APPROVAL_FLAG = "--owner-approved";

export function checkApproval(argv = process.argv.slice(2)) {
  if (argv.includes(APPROVAL_FLAG)) return { ok: true };
  return {
    ok: false,
    message: [
      "Not publishing: putting the site online needs the owner's explicit go-ahead.",
      "",
      `When approved:  pnpm site:deploy -- ${APPROVAL_FLAG}`,
      "(needs `wrangler login`, or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID)",
    ].join("\n"),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const approval = checkApproval();
  if (!approval.ok) {
    console.error(approval.message);
    process.exit(2);
  }
  const { buildSite, ROOT } = await import("./build.mjs");
  const { pages } = buildSite();
  console.log(`Built ${pages.length} pages.`);
  // Wrangler through Node directly, so it works without pnpm on PATH (BUG-002).
  const wrangler = resolve(ROOT, "node_modules/wrangler/bin/wrangler.js");
  const res = spawnSync(process.execPath, [wrangler, "deploy", "-c", "wrangler.site.jsonc"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  process.exit(res.status ?? 1);
}

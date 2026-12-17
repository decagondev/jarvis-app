// The one quality gate (`pnpm eval:gate`): lint, typecheck, the full test suite, the production build and the site build.
// CI runs exactly this. Steps call `npm run` so they work wherever Node is installed (BUG-002).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.cwd();
const report = path.join(root, ".vitest-eval-report.json");

function step(name, args) {
  console.log(`\n=== [eval:gate] ${name} ===`);
  const started = Date.now();
  // One command string (no argument array) so Windows resolves npm.cmd without Node's DEP0190 warning.
  const cmd = ["npm", ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");
  const res = spawnSync(cmd, { cwd: root, stdio: "inherit", shell: true });
  if (res.status !== 0) {
    console.error(`\n[eval:gate] FAILED at "${name}" (exit ${res.status ?? res.signal})`);
    process.exit(1);
  }
  console.log(`[eval:gate] ${name} passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

/** Fails on any failed, skipped or todo test, and on an empty run, so nothing passes by being switched off. */
export function assertTestReport(r) {
  const problems = [];
  if (!r.success) problems.push("suite did not succeed");
  if (r.numFailedTests > 0) problems.push(`${r.numFailedTests} failed`);
  if (r.numPendingTests > 0) problems.push(`${r.numPendingTests} skipped`);
  if (r.numTodoTests > 0) problems.push(`${r.numTodoTests} todo`);
  if (r.numPassedTests < 1) problems.push("no tests ran");
  return problems;
}

function main() {
  step("Lint & format (Biome)", ["run", "--silent", "lint"]);
  step("Typecheck (app, worker, tests)", ["run", "--silent", "typecheck"]);

  if (existsSync(report)) rmSync(report);
  step("Tests (Vitest)", [
    "exec",
    "--",
    "vitest",
    "run",
    "--reporter=default",
    "--reporter=json",
    `--outputFile=${report}`,
  ]);
  const r = JSON.parse(readFileSync(report, "utf8"));
  const problems = assertTestReport(r);
  if (problems.length) {
    console.error(`[eval:gate] Test report rejected: ${problems.join(", ")}`);
    process.exit(1);
  }
  console.log(`[eval:gate] ${r.numPassedTests} tests passed in ${r.numPassedTestSuites} suites`);

  step("Production build", ["run", "--silent", "build"]);
  step("Bundle budget", ["exec", "--", "node", "scripts/eval/bundle-budget.mjs"]);
  step("Site build", ["run", "--silent", "site:build"]);
  console.log("\n[eval:gate] ALL CHECKS PASSED");
}

// Run only when executed directly (`node scripts/eval/gate.mjs`), not when imported by its test.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

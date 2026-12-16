// `pnpm site:snapshot`: refreshes the site's data snapshots, which are committed so the site builds
// offline and the same commit always builds the same site.
//   site/data/plan.json     the plan (stages > waves > epics > slices) with each slice's issue and its
//                           status on the "Jarvis delivery" board, read with the owner's gh login
//   site/data/quality.json  test counts by layer, contract suites per adapter, the gate and the audits,
//                           from a full Vitest run
// Run it at each wave close-out (and whenever the site should show fresher numbers).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { ROOT } from "./build.mjs";
import { parseStages } from "./devlog.mjs";

const BOARD = { number: "18", owner: "decagondev" };
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
/** npx is a .cmd shim on Windows, which needs a shell; the command line is fixed, not user input. */
const npx = (line, opts = {}) =>
  execFileSync(`npx ${line}`, { cwd: ROOT, encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024, ...opts });
const read = (f) => readFileSync(resolve(ROOT, f), "utf8");
const today = () => new Date().toISOString().slice(0, 10);
const commit = () => run("git", ["rev-parse", "--short", "HEAD"]).trim();

/** The plan from slices.json and the roadmap, joined with issue numbers and board status. */
export function buildPlan({ slicesJson, roadmapMarkdown, issues, boardStatus, date }) {
  const sliceIssue = new Map();
  for (const i of issues) {
    const m = /^\[(S\d+)\]/.exec(i.title);
    if (m) sliceIssue.set(m[1], i);
  }
  const epicIssue = new Map();
  for (const i of issues) {
    const m = /^\[EPIC (E\d+)\]/.exec(i.title);
    if (m) epicIssue.set(m[1], i);
  }
  const waveNumber = (label) => Number(/wave:(\d+)/.exec(label)?.[1]);
  const slices = slicesJson.slices.map((s) => {
    const issue = sliceIssue.get(s.id);
    return {
      id: s.id,
      epic: s.epic,
      wave: waveNumber(s.wave_label),
      title: s.title.replace(/^\[S\d+\]\s*/, ""),
      size: s.size_label.replace("size:", ""),
      priority: s.priority_label.replace("priority:", ""),
      issue: issue?.number ?? null,
      url: issue?.url ?? null,
      status: (issue && boardStatus.get(issue.number)) ?? (issue?.state === "CLOSED" ? "Done" : "Todo"),
    };
  });
  const waves = slicesJson.milestones.map((m, n) => {
    const [, name = m.title] = /—\s*(.+)$/.exec(m.title) ?? [];
    const inWave = slices.filter((s) => s.wave === n);
    const epicIds = [...new Set(inWave.map((s) => s.epic))];
    return {
      number: n,
      name,
      description: m.description,
      epics: epicIds.map((id) => {
        const e = slicesJson.epics.find((x) => x.id === id);
        return {
          id,
          title: e.title.replace(/^\[EPIC E\d+\]\s*/, ""),
          goal: e.goal,
          issue: epicIssue.get(id)?.number ?? null,
          url: epicIssue.get(id)?.url ?? null,
          slices: inWave.filter((s) => s.epic === id).map(({ epic, wave, ...rest }) => rest),
        };
      }),
    };
  });
  return { snapshot: date, stages: parseStages(roadmapMarkdown), waves };
}

const LAYERS = [
  {
    id: "shared",
    name: "Shared logic",
    how: "Plain unit tests of code both runtimes use: parsers, validators, the SSRF guard, context and errors.",
    test: (f) => f.startsWith("src/shared/"),
  },
  {
    id: "contracts",
    name: "Adapters and contracts",
    how: "Every provider adapter runs the same contract suite against recorded wire formats, plus adapter-specific tests.",
    test: (f) => /^src\/worker\/(providers|adapters)\//.test(f),
  },
  {
    id: "api",
    name: "API routes",
    how: "Requests through the real Hono app with D1 simulated by node:sqlite: auth, ownership (IDOR), validation and streaming.",
    test: (f) => f.startsWith("src/worker/"),
  },
  {
    id: "ui",
    name: "UI components",
    how: "React components in jsdom with Testing Library and axe: behaviour, keyboard use and accessibility.",
    test: (f) => f.startsWith("src/client/"),
  },
  {
    id: "architecture",
    name: "Architecture rules",
    how: "Import boundaries between client, worker and shared code, checked on every file.",
    test: (f) => f === "src/architecture.test.ts",
  },
  {
    id: "site",
    name: "Site generator",
    how: "Every page, link and anchor of this site, axe on every page, the devlog and register parsers and the diagrams.",
    test: (f) => f.startsWith("scripts/site/"),
  },
  { id: "tooling", name: "Tooling", how: "Deploy, smoke and gate scripts.", test: () => true },
];

/** Groups a Vitest JSON report into layers and contract suites. */
export function buildQuality({ report, root, gateSource, date, commitSha }) {
  const layers = LAYERS.map((l) => ({ id: l.id, name: l.name, how: l.how, files: 0, tests: 0 }));
  const contracts = new Map();
  for (const file of report.testResults) {
    const rel = relative(root, file.name).replace(/\\/g, "/");
    const i = LAYERS.findIndex((l) => l.test(rel));
    layers[i].files += 1;
    layers[i].tests += file.assertionResults.length;
    for (const a of file.assertionResults) {
      const m = /^(\w+) contract: (\w+)$/.exec(a.ancestorTitles[0] ?? "");
      if (!m) continue;
      const port = contracts.get(m[1]) ?? new Map();
      port.set(m[2], (port.get(m[2]) ?? 0) + 1);
      contracts.set(m[1], port);
    }
  }
  return {
    snapshot: date,
    commit: commitSha,
    total: report.numTotalTests,
    passed: report.numPassedTests,
    files: report.testResults.length,
    layers: layers.filter((l) => l.files > 0),
    contracts: [...contracts].map(([port, kinds]) => ({
      port,
      kinds: [...kinds].map(([kind, tests]) => ({ kind, tests })).sort((a, b) => a.kind.localeCompare(b.kind)),
    })),
    gate: [...gateSource.matchAll(/step\("([^"]+)"/g)].map((m) => m[1]),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(ROOT, "scripts/site/snapshot.mjs")) {
  const date = today();
  const issues = JSON.parse(
    run("gh", ["issue", "list", "--state", "all", "--limit", "300", "--json", "number,title,state,url"]),
  );
  const items = JSON.parse(
    run("gh", ["project", "item-list", BOARD.number, "--owner", BOARD.owner, "--format", "json", "--limit", "300"]),
  ).items;
  const boardStatus = new Map(items.filter((i) => i.content?.number).map((i) => [i.content.number, i.status]));
  const plan = buildPlan({
    slicesJson: JSON.parse(read("scripts/github/slices.json")),
    roadmapMarkdown: read("docs/PRODUCT_ROADMAP.md"),
    issues,
    boardStatus,
    date,
  });
  writeFileSync(resolve(ROOT, "site/data/plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  console.log(
    `plan.json: ${plan.waves.reduce((n, w) => n + w.epics.reduce((k, e) => k + e.slices.length, 0), 0)} slices`,
  );

  const dir = mkdtempSync(join(tmpdir(), "jarvis-quality-"));
  const out = join(dir, "vitest.json");
  try {
    // JARVIS_SNAPSHOT tells the snapshot check not to judge the snapshot being replaced, or one
    // recorded failure would keep every later snapshot failing.
    npx(`vitest run --reporter=json "--outputFile=${out}"`, {
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, JARVIS_SNAPSHOT: "1" },
    });
  } catch {
    console.error("Some tests failed; the snapshot records the failures as they are.");
  }
  const quality = buildQuality({
    report: JSON.parse(readFileSync(out, "utf8")),
    root: ROOT,
    gateSource: read("scripts/eval/gate.mjs"),
    date,
    commitSha: commit(),
  });
  rmSync(dir, { recursive: true, force: true });
  writeFileSync(resolve(ROOT, "site/data/quality.json"), `${JSON.stringify(quality, null, 2)}\n`);
  console.log(`quality.json: ${quality.passed}/${quality.total} tests in ${quality.files} files`);
}

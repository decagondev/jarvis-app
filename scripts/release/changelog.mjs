// `pnpm changelog [-- --version 0.2.0]`: writes CHANGELOG.md from the conventional commits on main (S29).
// Each tag is a release; commits after the newest tag are "Unreleased", or the given --version (used when
// preparing a release, before its tag exists). Release commits (`chore(release): …`) are left out.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = "https://github.com/decagondev/jarvis-app";

const GROUPS = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["perf", "Performance"],
  ["refactor", "Refactoring"],
  ["docs", "Documentation"],
  ["test", "Tests"],
  ["ci", "CI"],
  ["chore", "Maintenance"],
];

/** A commit subject as type, scope, description and the PR or issue numbers it ends with. */
export function parseSubject(subject) {
  const conventional = /^(\w+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/.exec(subject);
  // Early slices sometimes used "S19: …"; they were features.
  const slice = /^(S\d+):\s+(.+)$/.exec(subject);
  let type;
  let scope = null;
  let rest;
  let breaking = false;
  if (slice) {
    type = "feat";
    scope = slice[1];
    rest = slice[2];
  } else if (conventional) {
    [, type, scope = null, , rest] = conventional;
    breaking = conventional[3] === "!";
  } else return { type: "other", scope: null, description: subject, refs: [], breaking: false };
  const refs = [];
  let description = rest;
  for (let m = /\s*\(#(\d+)\)$/.exec(description); m; m = /\s*\(#(\d+)\)$/.exec(description)) {
    refs.unshift(Number(m[1]));
    description = description.slice(0, m.index);
  }
  return { type: type.toLowerCase(), scope, description, refs, breaking };
}

const isRelease = (c) => c.type === "chore" && c.scope === "release";

/** One release's Markdown: grouped by type, newest first within each group. */
export function renderRelease({ version, date, commits }) {
  const parsed = commits
    .map((c) => ({ ...parseSubject(c.subject), hash: c.hash }))
    .filter((c) => c.type !== "other" && !isRelease(c));
  const lines = [
    `## ${version === "Unreleased" ? "Unreleased" : `[${version}](${REPO}/releases/tag/v${version})`}${date ? ` — ${date}` : ""}`,
    "",
  ];
  for (const [type, title] of GROUPS) {
    const items = parsed.filter((c) => c.type === type);
    if (!items.length) continue;
    lines.push(`### ${title}`, "");
    for (const c of items) {
      // The last number is the PR (squash merges append it); earlier ones are the issue it closed.
      const pr = c.refs.at(-1);
      const link = pr ? ` ([#${pr}](${REPO}/pull/${pr}))` : ` (${c.hash.slice(0, 7)})`;
      lines.push(`- ${c.breaking ? "**Breaking:** " : ""}${c.scope ? `**${c.scope}:** ` : ""}${c.description}${link}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function renderChangelog(releases) {
  return (
    `# Changelog\n\nGenerated from the conventional commits on \`main\` by \`pnpm changelog\`; edit commit messages, not this file. Dates are when each release was tagged.\n\n${releases.map(renderRelease).join("\n")}`.trimEnd() +
    "\n"
  );
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function commitsIn(range) {
  const out = git("log", "--first-parent", "--format=%H%x1f%s", ...(range ? [range] : []));
  return out
    ? out.split("\n").map((l) => {
        const [hash, subject] = l.split("\x1f");
        return { hash, subject };
      })
    : [];
}

function main() {
  const args = process.argv.slice(2);
  const version = args.includes("--version") ? args[args.indexOf("--version") + 1] : null;
  const today = new Date().toISOString().slice(0, 10);
  const tags = git("tag", "--list", "v*", "--sort=creatordate").split("\n").filter(Boolean);
  const releases = [];
  const head = tags.length ? `${tags.at(-1)}..HEAD` : "HEAD";
  const pending = commitsIn(head);
  if (pending.length)
    releases.push({ version: version ?? "Unreleased", date: version ? today : null, commits: pending });
  for (let i = tags.length - 1; i >= 0; i--) {
    const range = i ? `${tags[i - 1]}..${tags[i]}` : tags[i];
    const date = git("log", "-1", "--format=%as", tags[i]);
    releases.push({ version: tags[i].replace(/^v/, ""), date, commits: commitsIn(range) });
  }
  const root = resolve(import.meta.dirname, "../..");
  writeFileSync(join(root, "CHANGELOG.md"), renderChangelog(releases));
  console.log(`CHANGELOG.md: ${releases.map((r) => `${r.version} (${r.commits.length} commits)`).join(", ")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

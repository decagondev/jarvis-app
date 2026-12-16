// Turns docs/DEVLOG.md and docs/BUGS_AND_MITIGATIONS.md into structured data and site pages.
import { Marked } from "marked";
import { escapeHtml, githubSlug, renderInline, renderMarkdown, stripHtml } from "./markdown.mjs";

export const pad = (n) => String(n).padStart(3, "0");
export const entryPath = (n) => `/devlog/entry-${pad(n)}/`;

export class DevlogFormatError extends Error {
  constructor(message) {
    super(`docs/DEVLOG.md: ${message}`);
    this.name = "DevlogFormatError";
  }
}

const META =
  /^\*\*Date:\*\*\s*(.*?)\s*\|\s*\*\*Slice\(s\):\*\*\s*(.*?)\s*\|\s*\*\*Wave:\*\*\s*(.*?)\s*\|\s*\*\*Status:\*\*\s*(.*?)\s*$/;

/**
 * Entries are `## Entry #NNN — Title` blocks followed by the meta line
 * `**Date:** YYYY-MM-DD | **Slice(s):** … | **Wave:** … | **Status:** …`. The template above the first
 * entry (`#NNN`) is skipped. A malformed entry throws, so a broken devlog fails the build.
 */
export function parseDevlog(markdown) {
  const lines = markdown.split(/\r?\n/);
  const starts = [];
  let fenced = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) fenced = !fenced;
    else if (!fenced && /^## Entry #\d+\b/.test(l)) starts.push(i);
  });
  const entries = starts.map((start, k) => {
    const end = k + 1 < starts.length ? starts[k + 1] : lines.length;
    const head = /^## Entry #(\d+) — (.+?)\s*$/.exec(lines[start]);
    if (!head) throw new DevlogFormatError(`line ${start + 1}: heading must be "## Entry #NNN — Title"`);
    const number = Number(head[1]);
    const where = `Entry #${head[1]} (line ${start + 1})`;
    const metaLine = lines.slice(start + 1, end).find((l) => l.trim());
    const meta = metaLine && META.exec(metaLine.trim());
    if (!meta)
      throw new DevlogFormatError(
        `${where}: the line after the heading must be "**Date:** YYYY-MM-DD | **Slice(s):** … | **Wave:** … | **Status:** …"`,
      );
    const [, date, sliceText, wave, status] = meta;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
      throw new DevlogFormatError(`${where}: date "${date}" is not YYYY-MM-DD`);
    if (!status) throw new DevlogFormatError(`${where}: status is empty`);

    const body = lines
      .slice(start + 1, end)
      .join("\n")
      .replace(metaLine, "")
      .replace(/\n-{3,}\s*$/g, "")
      .trim();
    const sections = [];
    let current = null;
    let inFence = false;
    for (const line of body.split("\n")) {
      if (/^\s*```/.test(line)) inFence = !inFence;
      const h = !inFence && /^### (.+)$/.exec(line);
      if (h) {
        current = { heading: h[1].trim(), lines: [] };
        sections.push(current);
      } else if (current) current.lines.push(line);
    }
    if (!sections.some((s) => /^what was built$/i.test(s.heading)))
      throw new DevlogFormatError(`${where}: missing a "### What Was Built" section`);

    const rawTitle = head[2];
    return {
      number,
      anchor: githubSlug(lines[start].replace(/^## /, "")),
      title: rawTitle.replace(/\s*\(#\d+\)\s*$/, "").replace(/^S\d+:\s*/, ""),
      issue: /\(#(\d+)\)\s*$/.exec(rawTitle)?.[1] ?? null,
      date,
      slices: [...sliceText.matchAll(/`(S\d+)`/g)].map((m) => m[1]),
      sliceLabel: sliceText.replace(/`/g, ""),
      wave,
      status,
      completed: /^completed/i.test(status),
      markdown: body,
      sections: sections.map((s) => ({ heading: s.heading, markdown: s.lines.join("\n").trim() })),
    };
  });
  entries.forEach((e, i) => {
    if (e.number !== i + 1)
      throw new DevlogFormatError(`entries must be numbered 1, 2, 3…; found #${pad(e.number)} at position ${i + 1}`);
  });
  if (!entries.length) throw new DevlogFormatError("no entries found");
  return entries;
}

/** First bullet (or paragraph) of "What Was Built", flattened to plain text, for index cards. */
export function summarise(entry, max = 230) {
  const sec = entry.sections.find((s) => /what was built/i.test(s.heading)) ?? entry.sections[0];
  if (!sec) return "";
  const first = sec.markdown.split(/\n(?=[-*] |\d+\. )/)[0].replace(/^[-*]\s+|^\d+\.\s+/, "");
  const text = stripHtml(renderInline(first.replace(/\n\s*/g, " ")), "");
  return text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : text;
}

/** Status text to a filter bucket. Risks have richer statuses ("Planned (S06)", "Accepted (S04)"). */
export function statusBucket(status) {
  for (const b of ["resolved", "mitigated", "planned", "monitored", "accepted", "open"])
    if (new RegExp(`^${b}`, "i").test(status)) return b;
  return "in progress";
}

/** The top-level area ("Tooling / Vite" -> "Tooling"), used for the area filter. */
export const areaGroup = (area) => area.split("/")[0].trim();

/** Reads the severity rubric, risks table and bug table from the register's markdown. */
export function parseRegisters(markdown) {
  const tables = new Marked({ gfm: true }).lexer(markdown).filter((t) => t.type === "table");
  const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.header.map((h, i) => [h.text, r[i]])));
  const byHeader = (first) => tables.find((t) => t.header[0].text === first);
  const html = (c) => renderInline(c?.text ?? "");
  const plain = (c) => stripHtml(html(c));
  const rubric = byHeader("Level");
  const risks = byHeader("ID");
  const bugs = byHeader("Bug ID");
  if (!risks || !bugs) throw new Error("docs/BUGS_AND_MITIGATIONS.md: risk table (ID) or bug table (Bug ID) not found");
  return {
    rubric: rubric
      ? rowsOf(rubric).map((r) => ({
          level: plain(r.Level),
          definition: html(r.Definition),
          action: html(r["Target Action"]),
        }))
      : [],
    risks: rowsOf(risks).map((r) => ({
      id: plain(r.ID),
      area: plain(r.Area),
      risk: html(r["Risk / Pitfall"]),
      mitigation: html(r["Mitigation Strategy"]),
      status: plain(r.Status),
      bucket: statusBucket(plain(r.Status)),
    })),
    bugs: rowsOf(bugs).map((r) => ({
      id: plain(r["Bug ID"]),
      issue: plain(r["GitHub Issue"]),
      severity: plain(r.Severity).match(/^P\d/)?.[0] ?? plain(r.Severity),
      area: plain(r.Area),
      summary: html(r.Summary),
      cause: html(r["Root Cause"]),
      fix: html(r["Mitigation / Fix"]),
      status: plain(r.Status),
      bucket: statusBucket(plain(r.Status)),
    })),
  };
}

/** Slices done per wave: a slice is done when a Completed devlog entry names it. */
export function waveProgress(entries, slicesJson) {
  const done = new Set(entries.filter((e) => e.completed).flatMap((e) => e.slices));
  return slicesJson.milestones.map((m, number) => {
    const ids = slicesJson.slices.filter((s) => s.milestone === m.title).map((s) => s.id);
    const finished = ids.filter((id) => done.has(id));
    return {
      number,
      title: m.title,
      name: m.title.split(/\s+—\s+/)[1] ?? m.title,
      description: m.description,
      slices: ids,
      done: finished.length,
      total: ids.length,
      complete: ids.length > 0 && finished.length === ids.length,
    };
  });
}

/** Stages from the roadmap's "Delivery Stages & Exit Gates" table: [{ name, waves: number[], gate }]. */
export function parseStages(roadmapMarkdown) {
  const table = new Marked({ gfm: true })
    .lexer(roadmapMarkdown)
    .find((t) => t.type === "table" && t.header[0].text === "Stage");
  if (!table) return [];
  return table.rows.map((r) => ({
    name: stripHtml(renderInline(r[0].text)),
    waves: [...r[1].text.matchAll(/Wave (\d+)/g)].map((m) => Number(m[1])),
    gate: r[2] ? stripHtml(renderInline(r[2].text)) : "",
  }));
}

/** The first stage with an unfinished wave (stages without waves, like planning, are done once work starts). */
export function currentStage(stages, waves) {
  const complete = new Set(waves.filter((w) => w.complete).map((w) => w.number));
  return stages.find((s) => s.waves.length && s.waves.some((n) => !complete.has(n))) ?? stages[stages.length - 1];
}

const pill = (text, cls = "") => `<span class="pill${cls ? ` ${cls}` : ""}">${escapeHtml(text)}</span>`;
const shortStatus = (s) => s.replace(/\s*\(.*$/, "");
const waveAnchor = (wave, waves) => {
  const n = /^Wave (\d+)/.exec(wave)?.[1];
  const w = n != null && waves.find((x) => x.number === Number(n));
  return w ? `/roadmap/#${githubSlug(w.title)}` : null;
};

function entryPills(e, { latest, waves, repo }) {
  const out = [];
  if (latest) out.push(pill("Latest", "pill-accent"));
  for (const s of e.slices) {
    const href = repo && e.issue && e.slices.length === 1 ? `${repo}/issues/${e.issue}` : null;
    out.push(
      href
        ? `<a class="pill pill-link" href="${escapeHtml(href)}" rel="noopener noreferrer" aria-label="${s}, issue #${e.issue} on GitHub">${s}</a>`
        : pill(s),
    );
  }
  if (!e.slices.length && e.sliceLabel) out.push(pill(e.sliceLabel.replace(/\s*\(.*\)$/, "")));
  const wHref = waveAnchor(e.wave, waves);
  out.push(wHref ? `<a class="pill pill-link" href="${wHref}">${escapeHtml(e.wave)}</a>` : pill(e.wave));
  return out.join(" ");
}

function whereItIsNow({ entries, waves, stage }) {
  const latest = entries[entries.length - 1];
  const lastSlice = [...entries].reverse().find((e) => e.completed && e.slices.length);
  const slicesDone = waves.reduce((n, w) => n + w.done, 0);
  const slicesTotal = waves.reduce((n, w) => n + w.total, 0);
  const rows = [
    ["Stage", escapeHtml(stage?.name ?? "n/a")],
    [
      "Latest slice",
      lastSlice
        ? `<a href="${entryPath(lastSlice.number)}">${lastSlice.slices.join(", ")}: ${escapeHtml(lastSlice.title)}</a>`
        : "none yet",
    ],
    ["Slices done", `${slicesDone} of ${slicesTotal}`],
    ["Waves done", `${waves.filter((w) => w.complete).length} of ${waves.length}`],
    ["Last entry", `<time datetime="${latest.date}">${latest.date}</time>`],
  ];
  return `<aside class="now-card" aria-labelledby="now-title"><h2 id="now-title">Where it is now</h2><dl>${rows
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl><p class="small"><a href="/devlog/feed.xml">Subscribe (Atom feed)</a></p></aside>`;
}

function rail(entries, currentNumber) {
  const latest = entries[entries.length - 1].number;
  const items = [...entries]
    .reverse()
    .map((e) => {
      const here = e.number === currentNumber;
      return `<li><a href="${entryPath(e.number)}"${here ? ' aria-current="page"' : ""}><span class="rail-n">Entry ${pad(e.number)} · <time datetime="${e.date}">${e.date}</time>${e.number === latest ? ` ${pill("Latest", "pill-accent")}` : ""}</span><span class="rail-t">${escapeHtml(e.title)}</span></a></li>`;
    })
    .join("");
  return `<nav class="rail" aria-label="Devlog entries"><h2 class="rail-title">Entries</h2><ol>${items}</ol></nav>`;
}

/**
 * @param {{ devlogMarkdown: string, registerMarkdown: string, roadmapMarkdown: string, slicesJson: object, resolveLink?: (href: string) => string|null, links?: Record<string,string> }} ctx
 */
export function buildDevlogPages({
  devlogMarkdown,
  registerMarkdown,
  roadmapMarkdown,
  slicesJson,
  resolveLink = () => null,
  links = {},
}) {
  const entries = parseDevlog(devlogMarkdown);
  const registers = parseRegisters(registerMarkdown);
  const waves = waveProgress(entries, slicesJson);
  const stages = parseStages(roadmapMarkdown);
  const stage = currentStage(stages, waves);
  const latest = entries[entries.length - 1];
  const ctx = { waves, repo: links.repo };
  const pages = [];

  entries.forEach((e, i) => {
    // Entry sections are ### in the devlog; on their own page they become h2 under the entry's h1.
    const { html, headings } = renderMarkdown(e.markdown.replace(/^### /gm, "## "), { resolveLink });
    const prev = entries[i - 1];
    const next = entries[i + 1];
    const navCard = (x, rel, label) =>
      x
        ? `<a class="card" rel="${rel}" href="${entryPath(x.number)}"><span class="muted small">${label}</span><strong>Entry ${pad(x.number)}: ${escapeHtml(x.title)}</strong></a>`
        : "<span></span>";
    pages.push({
      path: entryPath(e.number),
      title: `Entry ${pad(e.number)}: ${e.title}`,
      description: summarise(e, 160),
      feed: true,
      body: `<div class="wrap page devlog-layout">
${rail(entries, e.number)}
<article class="post">
<header class="post-head"><p class="eyebrow">Devlog · Entry ${pad(e.number)} · <time datetime="${e.date}">${e.date}</time></p><h1>${escapeHtml(e.title)}</h1>
<div class="pills">${entryPills(e, { ...ctx, latest: e === latest })} ${pill(shortStatus(e.status), e.completed ? "pill-ok" : "pill-warn")}</div></header>
<div class="prose">${html}</div>
<nav class="post-nav" aria-label="Previous and next entries">${navCard(prev, "prev", "Previous")}${navCard(next, "next", "Next")}</nav>
</article>
</div>`,
      text: stripHtml(html),
      headings: headings.map((h) => h.text),
    });
  });

  const cards = [...entries]
    .reverse()
    .map(
      (e) =>
        `<li class="entry-card"><h2 class="entry-title"><a href="${entryPath(e.number)}"><span class="entry-n">Entry ${pad(e.number)} · <time datetime="${e.date}">${e.date}</time></span> ${escapeHtml(e.title)}</a></h2><div class="pills">${entryPills(e, { ...ctx, latest: e === latest })}</div><p class="entry-sum">${escapeHtml(summarise(e))}</p></li>`,
    )
    .join("");
  pages.push({
    path: "/devlog/",
    title: "Devlog",
    description:
      "Every slice of Jarvis as it was built: what shipped, what broke, and why decisions went the way they did.",
    nav: { order: 10 },
    feed: true,
    body: `<div class="wrap page devlog-index">
<div class="index-main"><p class="eyebrow">Engineering journal</p><h1>Devlog</h1>
<p class="lead">One entry per slice, written as it shipped, newest first. Generated from <code>docs/DEVLOG.md</code>.</p>
<ol class="entry-list" reversed>${cards}</ol></div>
${whereItIsNow({ entries, waves, stage })}
</div>`,
    text: `Devlog ${entries.map((e) => e.title).join(" ")}`,
    headings: entries.map((e) => e.title),
  });

  const bugs = buildBugsPage(registers);
  bugs.searchEntries = [
    ...registers.bugs.map((b) => ({
      title: `${b.id}: ${stripHtml(b.summary).slice(0, 90)}`,
      url: `/bugs/#${b.id.toLowerCase()}`,
      text: stripHtml(`${b.summary} ${b.cause} ${b.fix} ${b.area} ${b.severity}`),
      headings: [b.area],
    })),
    ...registers.risks.map((r) => ({
      title: `${r.id}: ${r.area}`,
      url: `/bugs/#${r.id.toLowerCase()}`,
      text: stripHtml(`${r.risk} ${r.mitigation}`),
      headings: [r.area],
    })),
  ];
  pages.push(bugs);

  return { pages, entries, registers, waves, stage, stages };
}

const SEVERITIES = ["P0", "P1", "P2", "P3"];
const title = (v) => v[0].toUpperCase() + v.slice(1);

/** A filter form for one table. Hidden until filters.js runs, so without JavaScript the table is complete. */
function filterControls(label, tableId, groups) {
  const fieldsets = groups
    .map(
      ({ legend, name, values }) =>
        `<fieldset><legend>${legend}</legend>${values
          .map(
            (v) =>
              `<label class="chip"><input type="checkbox" name="${name}" value="${escapeHtml(v)}" checked> ${escapeHtml(title(v))}</label>`,
          )
          .join("")}</fieldset>`,
    )
    .join("");
  return `<form class="filters" data-filter-root data-filter-for="${tableId}" hidden aria-label="${label}">${fieldsets}<p class="muted small" role="status" aria-live="polite" data-filter-count></p></form>`;
}

const present = (rows, key, order = []) => {
  const seen = [...new Set(rows.map((r) => r[key]))];
  return seen.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
};

export function buildBugsPage({ rubric, risks, bugs }) {
  const count = (f) => bugs.filter(f).length;
  const stats = [
    ["bugs logged", bugs.length],
    ["resolved", count((b) => b.bucket === "resolved")],
    ["still open", count((b) => !["resolved", "mitigated"].includes(b.bucket))],
    ["risks tracked", risks.length],
  ]
    .map(([k, v]) => `<li class="stat"><strong>${v}</strong><span>${k}</span></li>`)
    .join("");

  const statusCell = (s, bucket) =>
    `${pill(shortStatus(s), `status-${bucket.replace(/\s/g, "-")}`)}${/\(/.test(s) ? `<br><span class="muted small">${escapeHtml(s.replace(/^[^(]*/, ""))}</span>` : ""}`;
  const bugRows = bugs
    .map(
      (
        b,
      ) => `<tr id="${b.id.toLowerCase()}" data-severity="${escapeHtml(b.severity)}" data-status="${b.bucket}" data-area="${escapeHtml(areaGroup(b.area))}">
<th scope="row">${escapeHtml(b.id)}<br><span class="muted small">${escapeHtml(b.issue)}</span></th>
<td>${pill(b.severity, `sev-${b.severity.toLowerCase()}`)}</td>
<td>${escapeHtml(b.area)}</td>
<td><div>${b.summary}</div><details><summary>Root cause and fix</summary><p><strong>Root cause.</strong> ${b.cause}</p><p><strong>Fix.</strong> ${b.fix}</p></details></td>
<td>${statusCell(b.status, b.bucket)}</td></tr>`,
    )
    .join("\n");
  const riskRows = risks
    .map(
      (r) =>
        `<tr id="${r.id.toLowerCase()}" data-status="${r.bucket}" data-area="${escapeHtml(areaGroup(r.area))}"><th scope="row">${escapeHtml(r.id)}</th><td>${escapeHtml(r.area)}</td><td>${r.risk}</td><td>${r.mitigation}</td><td>${statusCell(r.status, r.bucket)}</td></tr>`,
    )
    .join("\n");
  const rubricRows = rubric
    .map((r) => `<tr><th scope="row">${escapeHtml(r.level)}</th><td>${r.definition}</td><td>${r.action}</td></tr>`)
    .join("");
  const wrap = (label, inner) =>
    `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}">${inner}</div>`;
  const bugAreas = present(
    bugs.map((b) => ({ a: areaGroup(b.area) })),
    "a",
  );
  const riskAreas = present(
    risks.map((r) => ({ a: areaGroup(r.area) })),
    "a",
  );
  const STATUS_ORDER = ["open", "in progress", "planned", "monitored", "accepted", "mitigated", "resolved"];

  return {
    path: "/bugs/",
    title: "Bugs & Mitigations",
    description:
      "Every bug found while building Jarvis, its root cause and fix, plus the risks designed out before they bit.",
    nav: { order: 50, title: "Bugs" },
    body: `<div class="wrap page">
<p class="eyebrow">Honest accounting</p><h1>Bugs &amp; Mitigations</h1>
<p class="lead">What went wrong, why, and what stops it happening again. Generated from <code>docs/BUGS_AND_MITIGATIONS.md</code>, with statuses quoted as written.</p>
<ul class="stats">${stats}</ul>
<h2 id="bug-log">Bug log</h2>
${filterControls("Filter the bug log", "bug-table", [
  { legend: "Severity", name: "severity", values: present(bugs, "severity", SEVERITIES) },
  { legend: "Status", name: "status", values: present(bugs, "bucket", STATUS_ORDER) },
  { legend: "Area", name: "area", values: bugAreas },
])}
${wrap(
  "Bug log",
  `<table class="register" id="bug-table" data-filter-table><thead><tr><th scope="col">Bug</th><th scope="col">Severity</th><th scope="col">Area</th><th scope="col">What happened</th><th scope="col">Status</th></tr></thead><tbody>
${bugRows}
</tbody></table>`,
)}
<h2 id="risks">Proactive risks</h2>
<p>Pitfalls known in advance for this stack, and how each is mitigated.</p>
${filterControls("Filter the risks", "risk-table", [
  { legend: "Status", name: "status", values: present(risks, "bucket", STATUS_ORDER) },
  { legend: "Area", name: "area", values: riskAreas },
])}
${wrap(
  "Proactive risks",
  `<table class="register" id="risk-table" data-filter-table><thead><tr><th scope="col">Risk</th><th scope="col">Area</th><th scope="col">Pitfall</th><th scope="col">Mitigation</th><th scope="col">Status</th></tr></thead><tbody>
${riskRows}
</tbody></table>`,
)}
<h2 id="severity">Severity rubric</h2>
${wrap("Severity rubric", `<table><thead><tr><th scope="col">Level</th><th scope="col">Definition</th><th scope="col">Target action</th></tr></thead><tbody>${rubricRows}</tbody></table>`)}
</div>`,
    text: `Bugs and mitigations register ${stripHtml(bugs.map((b) => b.summary).join(" "))}`,
    headings: ["Bug log", "Proactive risks", "Severity rubric"],
  };
}

const xml = (s) => escapeHtml(s).replace(/'/g, "&apos;");

/** Atom feed of devlog entries, newest first. `site` is the site's absolute origin. */
export function buildFeed({ entries, site, resolveLink = () => null }) {
  const origin = site.replace(/\/$/, "");
  const updated = entries.reduce((max, e) => (e.date > max ? e.date : max), entries[0].date);
  const items = [...entries]
    .reverse()
    .map((e) => {
      const url = `${origin}${entryPath(e.number)}`;
      const { html } = renderMarkdown(e.markdown.replace(/^### /gm, "## "), { resolveLink });
      return `  <entry>
    <title>${xml(`Entry ${pad(e.number)}: ${e.title}`)}</title>
    <id>${xml(url)}</id>
    <link rel="alternate" type="text/html" href="${xml(url)}"/>
    <updated>${e.date}T00:00:00Z</updated>
    <summary>${xml(summarise(e, 300))}</summary>
    <content type="html">${xml(html)}</content>
  </entry>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Jarvis devlog</title>
  <subtitle>Every slice of Jarvis as it was built.</subtitle>
  <id>${xml(`${origin}/devlog/`)}</id>
  <link rel="self" type="application/atom+xml" href="${xml(`${origin}/devlog/feed.xml`)}"/>
  <link rel="alternate" type="text/html" href="${xml(`${origin}/devlog/`)}"/>
  <updated>${updated}T00:00:00Z</updated>
  <author><name>Jarvis project</name></author>
${items}
</feed>
`;
}

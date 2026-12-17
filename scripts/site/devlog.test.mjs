// @vitest-environment jsdom
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyFilters, initFilters } from "../../site/assets/filters.js";
import { buildSite } from "./build.mjs";
import {
  areaGroup,
  buildFeed,
  currentStage,
  DevlogFormatError,
  parseDevlog,
  parseRegisters,
  parseStages,
  statusBucket,
  summarise,
  waveProgress,
} from "./devlog.mjs";
import { buildLinkRegistry, makeLinkResolver } from "./links.mjs";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ROOT = resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");

const entry = (n, { meta, built = "- Built a thing.", title = `S0${n}: Thing ${n} (#${10 + n})` } = {}) =>
  `## Entry #${String(n).padStart(3, "0")} — ${title}
${meta ?? `**Date:** 2026-12-1${n} | **Slice(s):** \`S0${n}\` | **Wave:** Wave 0 | **Status:** Completed`}

### What Was Built
${built}

### Next Up
- More.
`;
const TEMPLATE = `# Devlog

## Entry Template

## Entry #NNN — SXX: Title (#issue)
**Date:** YYYY-MM-DD | **Slice(s):** \`SXX\` | **Wave:** Wave X | **Status:** In Progress / Completed

### What Was Built
- …

---
`;

describe("parseDevlog", () => {
  it("reads entries with the Jarvis meta line and skips the template", () => {
    const entries = parseDevlog(`${TEMPLATE}\n${entry(1)}\n---\n\n${entry(2)}`);
    expect(entries.map((e) => e.number)).toEqual([1, 2]);
    expect(entries[0]).toMatchObject({
      title: "Thing 1",
      issue: "11",
      date: "2026-12-11",
      slices: ["S01"],
      wave: "Wave 0",
      status: "Completed",
      completed: true,
    });
    expect(entries[0].sections.map((s) => s.heading)).toEqual(["What Was Built", "Next Up"]);
    expect(entries[0].markdown).not.toContain("**Date:**");
    expect(entries[0].markdown).not.toMatch(/---\s*$/);
  });

  it("keeps planning entries without slices", () => {
    const [e] = parseDevlog(
      entry(1, {
        title: "Project Kickoff",
        meta: "**Date:** 2026-12-15 | **Slice(s):** Pre-S01 (planning) | **Wave:** Stage 0 | **Status:** Completed",
      }),
    );
    expect(e).toMatchObject({
      title: "Project Kickoff",
      issue: null,
      slices: [],
      sliceLabel: "Pre-S01 (planning)",
      wave: "Stage 0",
    });
  });

  it("ignores headings inside code fences", () => {
    const [e] = parseDevlog(entry(1, { built: "```md\n## Entry #099 — not real\n### Not a section\n```" }));
    expect(e.sections.map((s) => s.heading)).toEqual(["What Was Built", "Next Up"]);
  });

  it.each([
    ["a missing meta line", entry(1, { meta: "Just text." }), /line after the heading must be/],
    [
      "the old meta line without a date",
      entry(1, { meta: "**Slice(s):** `S01` | **Wave:** Wave 0 | **Status:** Completed" }),
      /line after the heading/,
    ],
    [
      "a bad date",
      entry(1, { meta: "**Date:** 15/12/2026 | **Slice(s):** `S01` | **Wave:** Wave 0 | **Status:** Completed" }),
      /not YYYY-MM-DD/,
    ],
    [
      "an empty status",
      entry(1, { meta: "**Date:** 2026-12-15 | **Slice(s):** `S01` | **Wave:** Wave 0 | **Status:**" }),
      /line after the heading|status is empty/,
    ],
    ["no What Was Built section", entry(1).replace("### What Was Built", "### Built"), /What Was Built/],
    [
      "a heading without the dash",
      "## Entry #001 Title\n**Date:** 2026-12-15 | **Slice(s):** x | **Wave:** y | **Status:** z\n### What Was Built\n- x",
      /heading must be/,
    ],
    ["numbering that skips", `${entry(1)}\n${entry(3)}`, /numbered 1, 2, 3/],
    ["no entries at all", TEMPLATE, /no entries/],
  ])("fails the build on %s", (_name, md, message) => {
    expect(() => parseDevlog(md)).toThrow(DevlogFormatError);
    expect(() => parseDevlog(md)).toThrow(message);
  });

  it("parses the real devlog", () => {
    const entries = parseDevlog(read("docs/DEVLOG.md"));
    expect(entries.length).toBeGreaterThanOrEqual(9);
    expect(entries.find((e) => e.slices.includes("S01"))).toMatchObject({ issue: "12", completed: true });
  });

  it("summarises the first What Was Built bullet as plain text", () => {
    const [e] = parseDevlog(entry(1, { built: "- **Bold** `code` and a [link](x.md).\n- Second." }));
    expect(summarise(e)).toBe("Bold code and a link.");
  });
});

describe("registers", () => {
  const md = read("docs/BUGS_AND_MITIGATIONS.md");
  const { rubric, risks, bugs } = parseRegisters(md);

  it("reads every bug and risk row from the real register", () => {
    expect(bugs.length).toBe([...md.matchAll(/^\| \*\*BUG-\d+\*\* \|/gm)].length);
    expect(risks.length).toBe([...md.matchAll(/^\| \*\*RISK-\d+\*\* \|/gm)].length);
    expect(rubric.map((r) => r.level.slice(0, 2))).toEqual(["P0", "P1", "P2", "P3"]);
    expect(bugs[0]).toMatchObject({ id: "BUG-001", severity: "P1", bucket: "resolved" });
  });

  it("buckets statuses and groups areas for the filters", () => {
    expect(statusBucket("Resolved")).toBe("resolved");
    expect(statusBucket("Planned (S06)")).toBe("planned");
    expect(statusBucket("Mitigated for the DB (S01)")).toBe("mitigated");
    expect(statusBucket("Accepted (S04)")).toBe("accepted");
    expect(statusBucket("Sign-up gate done (S04). Rest planned")).toBe("in progress");
    expect(areaGroup("Tooling / Vite")).toBe("Tooling");
    expect(areaGroup("Secrets")).toBe("Secrets");
  });
});

describe("progress and stages", () => {
  const slicesJson = JSON.parse(read("scripts/github/slices.json"));
  const stages = parseStages(read("docs/PRODUCT_ROADMAP.md"));

  it("reads the stages and their waves from the roadmap", () => {
    expect(stages[0]).toMatchObject({ name: "Stage 0 — Plan & Bootstrap", waves: [] });
    expect(stages[1]).toMatchObject({ name: "Stage 1 — Walking Skeleton", waves: [0] });
    expect(stages[2].gate).toMatch(/^Same conversation streamed from at least OpenAI/);
    expect(stages[9]).toMatchObject({ name: "Stage 9 — Release v0.2.0", waves: [8] });
    expect(stages.length).toBe(10);
  });

  it("counts a slice done only when a Completed entry names it", () => {
    const entries = parseDevlog(
      `${entry(1)}\n${entry(2, { meta: "**Date:** 2026-12-12 | **Slice(s):** `S02` | **Wave:** Wave 0 | **Status:** In Progress" })}`,
    );
    const waves = waveProgress(entries, slicesJson);
    expect(waves[0]).toMatchObject({ number: 0, name: "Foundation", done: 1, total: 8, complete: false });
    expect(currentStage(stages, waves).name).toBe("Stage 1 — Walking Skeleton");
  });

  it("moves to the next stage when a wave completes", () => {
    const all = slicesJson.slices.filter((s) => s.milestone.startsWith("Wave 0")).map((s) => s.id);
    const md = all
      .map((id, i) =>
        entry(i + 1, {
          meta: `**Date:** 2026-12-15 | **Slice(s):** \`${id}\` | **Wave:** Wave 0 | **Status:** Completed`,
        }),
      )
      .join("\n");
    const waves = waveProgress(parseDevlog(md), slicesJson);
    expect(waves[0].complete).toBe(true);
    expect(currentStage(stages, waves).name).toBe("Stage 2 — Text Assistant (MVP-1)");
  });
});

describe("links into the devlog and register", () => {
  const resolveLink = makeLinkResolver(buildLinkRegistry(ROOT));
  it("maps GitHub entry anchors to entry pages and keeps only row anchors on the bugs page", () => {
    expect(resolveLink("DEVLOG.md#entry-004--s01-walking-skeleton--d1-health-check-12")).toBe("/devlog/entry-004/");
    expect(resolveLink("DEVLOG.md")).toBe("/devlog/");
    expect(resolveLink("BUGS_AND_MITIGATIONS.md#bug-003")).toBe("/bugs/#bug-003");
    expect(resolveLink("BUGS_AND_MITIGATIONS.md#2-active-bug-log")).toBe("/bugs/");
  });
});

describe("Atom feed", () => {
  const entries = parseDevlog(`${entry(1)}\n${entry(2, { built: '- Uses <b>"quotes"</b> & ampersands.' })}`);
  const feed = buildFeed({ entries, site: "https://example.test/" });
  const doc = new DOMParser().parseFromString(feed, "application/xml");

  it("is well-formed Atom with absolute links, newest first", () => {
    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.documentElement.namespaceURI).toBe("http://www.w3.org/2005/Atom");
    const items = [...doc.querySelectorAll("entry")];
    expect(items.map((e) => e.querySelector("id").textContent)).toEqual([
      "https://example.test/devlog/entry-002/",
      "https://example.test/devlog/entry-001/",
    ]);
    expect(doc.querySelector("feed > updated").textContent).toBe("2026-12-12T00:00:00Z");
    expect(items[0].querySelector("content").textContent).toContain("<b>&quot;quotes&quot;</b> &amp; ampersands");
  });
});

describe("built devlog and bugs pages", () => {
  let out;
  let entries;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "jarvis-site-"));
    ({ pages: entries } = buildSite({ root: ROOT, outDir: out, date: "2026-12-16" }));
    entries = parseDevlog(read("docs/DEVLOG.md"));
  });
  const page = (f) => readFileSync(join(out, f), "utf8");

  it("writes a page per entry with the rail, pills and status", () => {
    for (const e of entries) {
      const html = page(`devlog/entry-${String(e.number).padStart(3, "0")}/index.html`);
      expect(html, `entry ${e.number}`).toContain('<nav class="rail" aria-label="Devlog entries">');
      expect(html).toContain(`<time datetime="${e.date}">`);
      expect(html).toMatch(/aria-current="page"><span class="rail-n">Entry \d{3}/);
    }
    const s01 = page("devlog/entry-004/index.html");
    expect(s01).toContain('href="https://github.com/decagondev/jarvis-app/issues/12"');
    expect(s01).toContain('href="/roadmap/#wave-0--foundation"');
    expect(s01).toContain('<span class="pill pill-ok">Completed</span>');
    const latest = page(`devlog/entry-${String(entries.length).padStart(3, "0")}/index.html`);
    expect(latest).toContain('<span class="pill pill-accent">Latest</span>');
  });

  it("shows where the project is now on the devlog index", () => {
    const html = page("devlog/index.html");
    const card = /<aside class="now-card"[\s\S]*?<\/aside>/.exec(html)[0];
    // Expected values come from the same sources, so this holds as the devlog grows.
    const waves = waveProgress(entries, JSON.parse(read("scripts/github/slices.json")));
    const stage = currentStage(parseStages(read("docs/PRODUCT_ROADMAP.md")), waves);
    const done = waves.reduce((n, w) => n + w.done, 0);
    expect(card).toContain(`<dt>Stage</dt><dd>${stage.name.replace("&", "&amp;")}</dd>`);
    const total = waves.reduce((n, w) => n + w.total, 0);
    expect(card).toContain(`<dt>Slices done</dt><dd>${done} of ${total}</dd>`);
    expect(card).toContain(`<dt>Waves done</dt><dd>${waves.filter((w) => w.complete).length} of ${waves.length}</dd>`);
    expect(card).toContain('href="/devlog/feed.xml"');
    expect(html.match(/<li class="entry-card">/g).length).toBe(entries.length);
  });

  it("links the feed from devlog pages and writes it", () => {
    expect(page("devlog/index.html")).toContain('<link rel="alternate" type="application/atom+xml"');
    const doc = new DOMParser().parseFromString(page("devlog/feed.xml"), "application/xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.querySelectorAll("entry").length).toBe(entries.length);
  });

  it("renders the register with row anchors and filters hidden until JavaScript runs", () => {
    const html = page("bugs/index.html");
    expect(html).toContain('<tr id="bug-001" data-severity="P1" data-status="resolved" data-area="Tooling">');
    expect(html).toMatch(/<tr id="risk-01" data-status="[a-z ]+" data-area="Cloudflare Workers">/);
    expect(html.match(/<form class="filters" data-filter-root data-filter-for="(bug|risk)-table" hidden/g).length).toBe(
      2,
    );
  });

  it("filters rows by severity, status and area, and a deep link reveals a hidden row", () => {
    document.body.innerHTML = /<main[\s\S]*<\/main>/.exec(page("bugs/index.html"))[0];
    initFilters(document);
    const form = document.querySelector('[data-filter-for="bug-table"]');
    const table = document.getElementById("bug-table");
    const total = table.querySelectorAll("tbody tr").length;
    expect(form.hidden).toBe(false);
    expect(form.querySelector("[data-filter-count]").textContent).toBe(`Showing ${total} of ${total}`);

    form.querySelector('input[name="severity"][value="P2"]').checked = false;
    const shown = applyFilters(form, table);
    expect(shown).toBe(table.querySelectorAll('tbody tr:not([data-severity="P2"])').length);
    expect([...table.querySelectorAll("tbody tr[hidden]")].every((r) => r.dataset.severity === "P2")).toBe(true);

    for (const box of form.querySelectorAll('input[name="area"]')) box.checked = box.value === "Tooling";
    applyFilters(form, table);
    expect([...table.querySelectorAll("tbody tr:not([hidden])")].every((r) => r.dataset.area === "Tooling")).toBe(true);

    const hiddenRow = table.querySelector("tbody tr[hidden]");
    window.location.hash = hiddenRow.id;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(hiddenRow.hidden).toBe(false);
  });
});

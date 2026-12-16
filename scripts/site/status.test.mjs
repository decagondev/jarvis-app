import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseStages } from "./devlog.mjs";
import { buildPlan, buildQuality } from "./snapshot.mjs";
import { buildPlanPages, buildProvidersPage, buildQualityPage, deliveringSlice, parseMatrix } from "./status.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(resolve(ROOT, f), "utf8");
const slicesJson = JSON.parse(read("scripts/github/slices.json"));
const roadmap = read("docs/PRODUCT_ROADMAP.md");

describe("plan snapshot (S33)", () => {
  const plan = JSON.parse(read("site/data/plan.json"));

  it("matches the plan exactly, so a changed plan needs a fresh `pnpm site:snapshot`", () => {
    const snap = plan.waves.flatMap((w) => w.epics.flatMap((e) => e.slices.map((s) => `${w.number}/${e.id}/${s.id}`)));
    const want = slicesJson.slices.map((s) => `${/wave:(\d+)/.exec(s.wave_label)[1]}/${s.epic}/${s.id}`);
    expect(snap.sort()).toEqual(want.sort());
    expect(plan.stages.map((s) => s.name)).toEqual(parseStages(roadmap).map((s) => s.name));
  });

  it("links every slice to its issue", () => {
    for (const s of plan.waves.flatMap((w) => w.epics.flatMap((e) => e.slices))) {
      expect(s.url, s.id).toMatch(/^https:\/\/github\.com\/decagondev\/jarvis-app\/issues\/\d+$/);
      expect(["Todo", "In Progress", "Done"], s.id).toContain(s.status);
    }
  });

  it("joins issues and board status by slice id, falling back to the issue state", () => {
    const issues = [
      { number: 12, title: "[S01] Walking Skeleton & D1 Health Check", state: "CLOSED", url: "u12" },
      { number: 13, title: "[S02] Schema", state: "OPEN", url: "u13" },
      { number: 1, title: "[EPIC E1] Platform", state: "OPEN", url: "u1" },
    ];
    const p = buildPlan({
      slicesJson,
      roadmapMarkdown: roadmap,
      issues,
      boardStatus: new Map([[13, "In Progress"]]),
      date: "2026-01-01",
    });
    const e1 = p.waves[0].epics.find((e) => e.id === "E1");
    expect(e1.issue).toBe(1);
    expect(e1.slices.slice(0, 3).map((s) => [s.id, s.issue, s.status])).toEqual([
      ["S01", 12, "Done"],
      ["S02", 13, "In Progress"],
      ["S03", null, "Todo"],
    ]);
  });

  it("renders a page per wave with status pills and issue links", () => {
    const pages = buildPlanPages(plan);
    expect(pages.map((p) => p.path)).toEqual(["/plan/", ...plan.waves.map((w) => `/plan/wave-${w.number}/`)]);
    const w1 = pages.find((p) => p.path === "/plan/wave-1/");
    expect(w1.body).toContain('aria-label="Issue #20 for S09 on GitHub"');
    expect(w1.body).toMatch(/pill-ok">Done/);
  });
});

describe("quality snapshot (S33)", () => {
  const report = {
    numTotalTests: 5,
    numPassedTests: 5,
    testResults: [
      { name: `${ROOT}/src/shared/a.test.ts`, assertionResults: [{ ancestorTitles: ["x"] }] },
      {
        name: `${ROOT}/src/worker/providers/chat.test.ts`,
        assertionResults: [
          { ancestorTitles: ["ChatModel contract: openai"] },
          { ancestorTitles: ["ChatModel contract: openai"] },
          { ancestorTitles: ["ChatModel contract: groq"] },
        ],
      },
      { name: `${ROOT}/src/worker/modules/x.routes.test.ts`, assertionResults: [{ ancestorTitles: ["routes"] }] },
    ],
  };

  it("groups tests by layer and contract suites by port and provider", () => {
    const q = buildQuality({
      report,
      root: ROOT,
      gateSource: 'step("Lint", x); step("Tests", y);',
      date: "d",
      commitSha: "abc",
    });
    expect(q.layers.map((l) => [l.id, l.files, l.tests])).toEqual([
      ["shared", 1, 1],
      ["contracts", 1, 3],
      ["api", 1, 1],
    ]);
    expect(q.contracts).toEqual([
      {
        port: "ChatModel",
        kinds: [
          { kind: "groq", tests: 1 },
          { kind: "openai", tests: 2 },
        ],
      },
    ]);
    expect(q.gate).toEqual(["Lint", "Tests"]);
  });

  it("the committed snapshot is complete and every test passed when it was taken", () => {
    const q = JSON.parse(read("site/data/quality.json"));
    // While pnpm site:snapshot runs, this file is the snapshot being replaced (see snapshot.mjs).
    if (process.env.JARVIS_SNAPSHOT !== "1") expect(q.passed).toBe(q.total);
    expect(q.layers.reduce((n, l) => n + l.tests, 0)).toBe(q.total);
    expect(q.contracts.map((c) => c.port).sort()).toEqual(["ChatModel", "ConnectionTester", "ModelCatalog"]);
    expect(buildQualityPage(q).body).toContain("Contract suites per adapter");
  });
});

describe("providers page (S33)", () => {
  it("marks a capability shipped only when its delivering slice is complete", () => {
    const page = buildProvidersPage({ roadmapMarkdown: roadmap, doneSlices: new Set(["S08", "S09"]) });
    expect(page.body).toContain("shipped S09");
    expect(page.body).toContain("planned S10");
    expect(page.body).toContain("planned S14");
    expect(deliveringSlice("Browser (Web Speech)", "TTS")).toBe("S15");
    expect(parseMatrix(roadmap).header.slice(0, 5)).toEqual(["Provider / Engine", "Chat", "Models list", "STT", "TTS"]);
  });
});

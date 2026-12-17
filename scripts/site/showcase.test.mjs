import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildSite } from "./build.mjs";
import {
  barChart,
  buildDemosPage,
  buildGalleryPages,
  buildLatencyPage,
  latencySnapshot,
  niceTicks,
  parseCsv,
  parseReleases,
  percentile,
} from "./showcase.mjs";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const HEADER =
  "time,kind,transport,provider,model,input_tokens,output_tokens,audio_seconds,characters,ttft_ms,total_ms,first_audio_ms,estimated_cost_usd";
const row = (provider, model, ttft, audio = "", kind = "chat") =>
  `2026-12-16T10:00:00.000Z,${kind},server,${provider},${model},7,2,,,${ttft},40,${audio},`;

describe("latency snapshot (S35)", () => {
  it("parses quoted cells, doubled quotes and CRLF", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([{ a: "x, y", b: 'say "hi"' }]);
  });

  it("groups chat turns by provider and model, ignoring speech rows and unknown times", () => {
    const csv = [
      HEADER,
      row("openai", "gpt-x", 300, 900),
      row("openai", "gpt-x", 500, ""),
      row("openai", "gpt-x", 400, 700),
      row("groq", "llama", 80, 400),
      row("workers-ai", "", "", "", "tts"),
    ].join("\r\n");
    const snap = latencySnapshot(csv, { source: "test", date: "2026-12-16" });
    expect(snap.turns).toBe(4);
    expect(snap.rows.map((r) => `${r.provider}/${r.model}`)).toEqual(["openai/gpt-x", "groq/llama"]);
    expect(snap.rows[0].ttft).toEqual({ p50: 400, p95: 500, samples: 3 });
    expect(snap.rows[0].firstAudio).toEqual({ p50: 700, p95: 900, samples: 2 });
  });

  it("keeps the server voices' time to first audio per engine, apart from chat turns (S43)", () => {
    const csv = [
      HEADER,
      row("openai", "gpt-x", 300, 900),
      row("groq", "canopylabs/orpheus-v1-english", "", 240, "tts"),
      row("groq", "canopylabs/orpheus-v1-english", "", 260, "tts"),
      row("openai", "tts-1", "", 480, "tts"),
      row("workers-ai", "", "", "", "tts"),
      row("workers-ai", "", "", "", "stt"),
    ].join("\n");
    const snap = latencySnapshot(csv, { source: "test", date: "2026-12-16" });
    expect(snap.turns).toBe(1);
    expect(snap.voices).toEqual([
      { engine: "groq", requests: 2, firstAudio: { p50: 240, p95: 260, samples: 2 } },
      { engine: "openai", requests: 1, firstAudio: { p50: 480, p95: 480, samples: 1 } },
      { engine: "workers-ai", requests: 1, firstAudio: { p50: null, p95: null, samples: 0 } },
    ]);
    const html = JSON.stringify(buildLatencyPage(snap));
    expect(html).toContain("Server voices");
    expect(html).toContain("groq");
  });

  it("uses nearest-rank percentiles and clean axis ticks", () => {
    expect(percentile([5, 1, 3], 50)).toBe(3);
    expect(percentile([], 50)).toBeNull();
    expect(niceTicks(870)).toEqual([0, 250, 500, 750, 1000]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it("draws one bar per pair with its p50 at the tip, p95 in the tooltip and a table", () => {
    const rows = [
      {
        provider: "openai",
        model: "gpt-x",
        turns: 3,
        ttft: { p50: 400, p95: 500, samples: 3 },
        firstAudio: { p50: null, p95: null, samples: 0 },
      },
      {
        provider: "groq",
        model: "llama",
        turns: 1,
        ttft: { p50: 80, p95: 80, samples: 1 },
        firstAudio: { p50: 400, p95: 400, samples: 1 },
      },
    ];
    const svg = barChart({ id: "t", title: "Time to first token", rows, metric: "ttft" });
    expect(svg.match(/class="chart-bar"/g)).toHaveLength(2);
    expect(svg).toContain("openai · gpt-x: p50 400 ms, p95 500 ms (3 samples)");
    expect(svg).toMatch(/class="chart-value"[^>]*>400 ms</);
    expect(svg).toContain("<caption>Time to first token, as a table</caption>");
    expect(svg).not.toMatch(/legend/i);
    // Pairs with no samples for a metric are left out of that chart.
    expect(
      barChart({ id: "a", title: "Time to first audio", rows, metric: "firstAudio" }).match(/class="chart-bar"/g),
    ).toHaveLength(1);
    expect(barChart({ id: "n", title: "Nothing", rows: [], metric: "ttft" })).toContain("No samples");
  });
});

describe("showcase pages (S35)", () => {
  it("links each gallery card to its tour stop, with the caption as alt text", () => {
    const [gallery, tour] = buildGalleryPages([
      { file: "chat-light-1280.png", title: "Chat", caption: "Replies stream in.", width: 1280, theme: "light" },
      { file: "shell-dark-360.png", title: "Phone, dark theme", caption: "At phone width.", width: 360, theme: "dark" },
    ]);
    expect(gallery.body).toContain('href="/tour/#chat"');
    expect(gallery.body).toContain('alt="Chat: Replies stream in."');
    expect(tour.body).toContain('id="phone-dark-theme"');
    expect(tour.body).toContain("tour-shot phone");
  });

  it("gives every demo a muted video, its length and a full transcript", () => {
    const page = buildDemosPage(
      [
        {
          file: "w.webm",
          title: "Wake word",
          summary: "s",
          seconds: 8,
          width: 1280,
          height: 860,
          transcript: [{ who: "You", text: "Hey Jarvis!" }],
        },
      ],
      "note",
    );
    expect(page.body).toMatch(/<video controls muted playsinline preload="metadata"/);
    expect(page.body).toContain('aria-describedby="wake-word-transcript"');
    expect(page.body).toContain("<dt>You</dt><dd>Hey Jarvis!</dd>");
    expect(page.body).toContain("8 seconds, no sound.");
  });

  it("reads releases from the changelog", () => {
    const releases = parseReleases(
      "# Changelog\n\n## Unreleased\n\n### Fixes\n\n- a\n\n## [0.1.0](https://x/releases/tag/v0.1.0) — 2026-12-16\n\n### Features\n\n- b\n- c\n\n### Fixes\n\n- d\n",
    );
    expect(releases).toEqual([
      { version: "Unreleased", url: null, date: null, groups: [{ title: "Fixes", count: 1 }] },
      {
        version: "0.1.0",
        url: "https://x/releases/tag/v0.1.0",
        date: "2026-12-16",
        groups: [
          { title: "Features", count: 2 },
          { title: "Fixes", count: 1 },
        ],
      },
    ]);
  });
});

describe("showcase in the built site (S35)", () => {
  const ROOT = resolve(import.meta.dirname, "../..");
  let out;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "jarvis-showcase-"));
    buildSite({ root: ROOT, outDir: out, date: "2026-12-16" });
  });
  const read = (f) => readFileSync(join(out, f), "utf8");

  it("builds the gallery, tour, demos, latency, releases and changelog pages", () => {
    for (const f of ["gallery", "tour", "demos", "latency", "releases", "changelog"])
      expect(existsSync(join(out, f, "index.html"))).toBe(true);
    expect(read("releases/index.html")).toContain("https://github.com/decagondev/jarvis-app/releases/tag/v0.1.0");
    expect(read("latency/index.html")).toContain('class="chart-bar"');
  });

  it("copies every screenshot and clip the pages use, and no index or CSV files", () => {
    const shots = JSON.parse(readFileSync(join(ROOT, "docs/screenshots/index.json"), "utf8"));
    for (const s of shots) expect(existsSync(join(out, "assets/screenshots", s.file))).toBe(true);
    const demos = JSON.parse(readFileSync(join(ROOT, "docs/demos/index.json"), "utf8"));
    for (const d of demos) expect(existsSync(join(out, "assets/demos", d.file))).toBe(true);
    expect(existsSync(join(out, "assets/screenshots/index.json"))).toBe(false);
    expect(existsSync(join(out, "assets/demos/index.json"))).toBe(false);
  });

  it("links each release card to its changelog heading", () => {
    const anchor = /href="\/changelog\/#([^"]+)">Changes/.exec(read("releases/index.html"))?.[1];
    expect(read("changelog/index.html")).toContain(`id="${anchor}"`);
  });
});

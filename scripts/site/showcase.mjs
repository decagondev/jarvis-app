// S35: the gallery and tour (from docs/screenshots/index.json), voice demos (docs/demos/index.json), the latency
// page (site/data/latency.json, a committed usage snapshot) and the changelog and release pages (CHANGELOG.md).
import { escapeHtml, githubSlug, renderMarkdown, stripHtml } from "./markdown.mjs";

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// ---- Latency snapshot ----

/** Parses CSV text (quoted cells, doubled quotes, CRLF) into objects keyed by the header row. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  const [header = [], ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

/** Nearest-rank percentile, as the app's usage dashboard computes it. */
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

const validMs = (n) => Number.isFinite(n) && n >= 0;
/** A column's times, skipping empty cells (unknown) rather than reading them as zero. */
const times = (rows, key) => rows.map((r) => (r[key] === "" ? Number.NaN : Number(r[key]))).filter(validMs);

/** Chat turns from a usage CSV export, grouped by provider and model, with p50/p95 first token and first audio. */
export function latencySnapshot(csv, { source, date }) {
  const chats = parseCsv(csv).filter((r) => r.kind === "chat");
  const groups = new Map();
  for (const r of chats) {
    const key = `${r.provider}\u0000${r.model}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const rows = [...groups.values()].map((rs) => {
    const ttft = times(rs, "ttft_ms");
    const audio = times(rs, "first_audio_ms");
    return {
      provider: rs[0].provider,
      model: rs[0].model,
      turns: rs.length,
      ttft: { p50: percentile(ttft, 50), p95: percentile(ttft, 95), samples: ttft.length },
      firstAudio: { p50: percentile(audio, 50), p95: percentile(audio, 95), samples: audio.length },
    };
  });
  rows.sort((a, b) => b.turns - a.turns || a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  // Server voices (S43): how long each engine took to start its audio, measured on the server.
  const engines = new Map();
  for (const r of parseCsv(csv).filter((r) => r.kind === "tts" && r.transport === "server")) {
    if (!engines.has(r.provider)) engines.set(r.provider, []);
    engines.get(r.provider).push(r);
  }
  const voices = [...engines.entries()]
    .map(([engine, rs]) => {
      const audio = times(rs, "first_audio_ms");
      return {
        engine,
        requests: rs.length,
        firstAudio: { p50: percentile(audio, 50), p95: percentile(audio, 95), samples: audio.length },
      };
    })
    .sort((a, b) => b.requests - a.requests || a.engine.localeCompare(b.engine));
  return { date, source, turns: chats.length, rows, voices };
}

// ---- Charts ----

const ms = (v) =>
  v === null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)} s` : `${Math.round(v)} ms`;

/** Clean axis ticks from zero to at least `max`. */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const ticks = [];
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Number(t.toFixed(6)));
  if (ticks.at(-1) < max) ticks.push(Number((ticks.at(-1) + step).toFixed(6)));
  return ticks;
}

/**
 * A horizontal bar chart of p50s (one series, so no legend), the p50 at each bar's tip, and p50, p95 and the
 * sample count in each bar's tooltip and in the table that follows. Colours come from CSS (`.chart-*`), so
 * the light and dark themes each use their own.
 */
export function barChart({ id, title, rows, metric }) {
  const data = rows.filter((r) => r[metric].samples > 0);
  if (!data.length) return `<p class="muted">No samples for ${escapeHtml(title.toLowerCase())} in this snapshot.</p>`;
  const labelW = 220;
  const plotW = 420;
  const valueW = 70;
  const band = 36;
  const bar = 20;
  const top = 8;
  const axisH = 28;
  const ticks = niceTicks(Math.max(...data.map((r) => r[metric].p50)));
  const max = ticks.at(-1);
  const x = (v) => labelW + (v / max) * plotW;
  const h = top + data.length * band + axisH;
  const w = labelW + plotW + valueW;
  const grid = ticks
    .map(
      (t) =>
        `<line class="chart-grid" x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${top + data.length * band}"/><text class="chart-axis" x="${x(t)}" y="${h - 8}" text-anchor="middle">${ms(t)}</text>`,
    )
    .join("");
  const bars = data
    .map((r, i) => {
      const y = top + i * band + (band - bar) / 2;
      const v = r[metric];
      const len = Math.max(2, x(v.p50) - labelW);
      const r4 = Math.min(4, len / 2);
      // Square at the baseline, 4px rounded at the data end.
      const path = `M${labelW},${y}h${len - r4}a${r4},${r4} 0 0 1 ${r4},${r4}v${bar - 2 * r4}a${r4},${r4} 0 0 1 -${r4},${r4}h-${len - r4}z`;
      const name = `${r.provider} · ${r.model}`;
      const tip = `${name}: p50 ${ms(v.p50)}, p95 ${ms(v.p95)} (${v.samples} sample${v.samples === 1 ? "" : "s"})`;
      return `<g class="chart-row" tabindex="0" role="listitem" aria-label="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title><rect class="chart-hit" x="0" y="${top + i * band}" width="${w}" height="${band}"/><text class="chart-label" x="${labelW - 10}" y="${y + bar / 2}" dy="0.35em" text-anchor="end">${escapeHtml(name.length > 30 ? `${name.slice(0, 29)}…` : name)}</text><path class="chart-bar" d="${path}"/><text class="chart-value" x="${labelW + len + 6}" y="${y + bar / 2}" dy="0.35em">${ms(v.p50)}</text></g>`;
    })
    .join("");
  const table = `<div class="table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(title)} table"><table class="data-table"><caption>${escapeHtml(title)}, as a table</caption><thead><tr><th scope="col">Provider</th><th scope="col">Model</th><th scope="col">p50</th><th scope="col">p95</th><th scope="col">Samples</th></tr></thead><tbody>${data
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.provider)}</td><td>${escapeHtml(r.model)}</td><td>${ms(r[metric].p50)}</td><td>${ms(r[metric].p95)}</td><td>${r[metric].samples}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
  return `<figure class="chart" aria-labelledby="${id}-title"><figcaption id="${id}-title"><strong>${escapeHtml(title)}</strong>, median (p50) per provider and model. Hover or focus a bar for p95.</figcaption><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="list" aria-label="${escapeHtml(title)}" class="chart-svg">${grid}${bars}</svg></figure>${table}`;
}

// ---- Pages ----

const page = ({ path, title, description, nav, body, text, headings = [] }) => ({
  path,
  title,
  description,
  nav,
  body,
  text,
  headings,
});

export function buildGalleryPages(screens) {
  const card = (s) =>
    `<li><a class="card shot-card" href="/tour/#${slug(s.title)}"><img src="/assets/screenshots/${escapeHtml(s.file)}" alt="${escapeHtml(`${s.title}: ${s.caption}`)}" loading="lazy" width="${s.width}" height="${s.width === 360 ? 780 : 860}"><h2>${escapeHtml(s.title)}</h2><p>${escapeHtml(s.caption)}</p></a></li>`;
  const gallery = page({
    path: "/gallery/",
    title: "Gallery",
    description: "Screens of the Jarvis app, taken in a real browser by the app audit.",
    nav: { order: 12 },
    body: `<div class="wrap page"><h1>Gallery</h1><p class="lead">Every screen here comes from a real Chrome session, driving the app against a local Worker and a stand-in model provider. <code>pnpm docs:screenshots</code> takes them again. Choose one to see it in the <a href="/tour/">tour</a>, watch the <a href="/demos/">voice demos</a>, or see how fast it answers on the <a href="/latency/">latency</a> page.</p><ul class="grid gallery">${screens.map(card).join("")}</ul></div>`,
    text: screens.map((s) => `${s.title} ${s.caption}`).join(" "),
    headings: screens.map((s) => s.title),
  });
  const stops = screens
    .map(
      (s, i) =>
        `<section class="tour-stop" id="${slug(s.title)}" aria-labelledby="${slug(s.title)}-h"><h2 id="${slug(s.title)}-h"><span class="pill">${i + 1} of ${screens.length}</span> ${escapeHtml(s.title)}</h2><p>${escapeHtml(s.caption)}</p><img class="tour-shot${s.width === 360 ? " phone" : ""}" src="/assets/screenshots/${escapeHtml(s.file)}" alt="${escapeHtml(`${s.title}: ${s.caption}`)}" loading="lazy" width="${s.width}" height="${s.width === 360 ? 780 : 860}"></section>`,
    )
    .join("");
  const tour = page({
    path: "/tour/",
    title: "Tour",
    description: "A guided tour of Jarvis, screen by screen.",
    body: `<div class="wrap page"><p class="eyebrow"><a href="/gallery/">Gallery</a></p><h1>Tour</h1><p class="lead">Jarvis, from the first message to the settings, in ${screens.length} screens.</p>${stops}</div>`,
    text: screens.map((s) => `${s.title} ${s.caption}`).join(" "),
    headings: screens.map((s) => s.title),
  });
  return [gallery, tour];
}

export function buildDemosPage(demos, note) {
  const items = demos
    .map(
      (d) =>
        `<section class="demo" aria-labelledby="${slug(d.title)}"><h2 id="${slug(d.title)}">${escapeHtml(d.title)}</h2><p>${escapeHtml(d.summary)}</p><video controls muted playsinline preload="metadata" width="${d.width}" height="${d.height}" aria-describedby="${slug(d.title)}-transcript"><source src="/assets/demos/${escapeHtml(d.file)}" type="video/webm"><a href="/assets/demos/${escapeHtml(d.file)}">Download the ${escapeHtml(d.title.toLowerCase())} clip</a></video><p class="muted small">${d.seconds} seconds, no sound.</p><h3>Transcript</h3><dl class="transcript" id="${slug(d.title)}-transcript">${d.transcript
          .map((t) => `<dt>${escapeHtml(t.who)}</dt><dd>${escapeHtml(t.text)}</dd>`)
          .join("")}</dl></section>`,
    )
    .join("");
  return page({
    path: "/demos/",
    title: "Voice demos",
    description: "Short clips of the wake word and barge-in, with full transcripts.",
    body: `<div class="wrap page"><h1>Voice demos</h1><p class="lead">${escapeHtml(note)}</p>${items}</div>`,
    text: demos.map((d) => `${d.title} ${d.summary} ${d.transcript.map((t) => t.text).join(" ")}`).join(" "),
    headings: demos.map((d) => d.title),
  });
}

export function buildLatencyPage(latency) {
  return page({
    path: "/latency/",
    title: "Latency",
    description: "Time to first token and time to first audio per provider and model, from a committed usage snapshot.",
    body: `<div class="wrap page"><h1>Latency</h1><p class="lead">How long Jarvis takes to start answering, from ${latency.turns} chat turns in a usage snapshot taken ${escapeHtml(latency.date)}.</p><p class="note">${escapeHtml(latency.source)}</p><h2>Time to first token</h2><p>From sending a message to the first words of the reply.</p>${barChart({ id: "ttft", title: "Time to first token", rows: latency.rows, metric: "ttft" })}<h2>Time to first audio</h2><p>From sending a message to the first sound of the spoken reply, for replies read aloud.</p>${barChart({ id: "ttfa", title: "Time to first audio", rows: latency.rows, metric: "firstAudio" })}<h2>Server voices</h2><p>From the server asking a voice engine to speak to its audio starting, per engine. The browser's own voices aren't measured here.</p>${barChart({ id: "voices", title: "Server voice first audio", rows: (latency.voices ?? []).map((v) => ({ provider: v.engine, model: "text to speech", firstAudio: v.firstAudio })), metric: "firstAudio" })}<h2>Where the numbers come from</h2><p>Every chat turn records its times (S26). In the app, Settings → Usage shows them live and exports them as CSV. This page is built from such an export, committed as <code>site/data/latency.json</code>, so the site stays static and repeatable. Medians and 95th percentiles use the nearest-rank method, as the app does.</p></div>`,
    text: `Latency time to first token time to first audio server voices ${latency.rows.map((r) => `${r.provider} ${r.model}`).join(" ")} ${(latency.voices ?? []).map((v) => v.engine).join(" ")}`,
    headings: ["Time to first token", "Time to first audio", "Server voices", "Where the numbers come from"],
  });
}

/** Releases parsed from CHANGELOG.md: version, date, link and the number of entries per group. */
export function parseReleases(changelog) {
  const out = [];
  const re = /^## (?:\[([^\]]+)\]\(([^)]+)\)|(Unreleased))(?: — (\d{4}-\d{2}-\d{2}))?$/gm;
  const heads = [...changelog.matchAll(re)];
  heads.forEach((m, i) => {
    const body = changelog.slice(m.index + m[0].length, heads[i + 1]?.index ?? changelog.length);
    const groups = [...body.matchAll(/^### (.+)$/gm)].map((g, j, all) => {
      const chunk = body.slice(g.index, all[j + 1]?.index ?? body.length);
      return { title: g[1], count: (chunk.match(/^- /gm) ?? []).length };
    });
    out.push({ version: m[1] ?? m[3], url: m[2] ?? null, date: m[4] ?? null, groups });
  });
  return out;
}

export function buildChangelogPages({ changelog, resolveLink }) {
  const { html, headings } = renderMarkdown(changelog, { resolveLink });
  const releases = parseReleases(changelog);
  const changelogPage = page({
    path: "/changelog/",
    title: "Changelog",
    description: "Every change in every Jarvis release, generated from the conventional commits.",
    body: `<div class="wrap page"><p class="eyebrow"><a href="/releases/">Releases</a></p><article class="prose">${html}</article></div>`,
    text: stripHtml(html),
    headings: headings.map((h) => h.text),
  });
  const cards = releases
    .map(
      (r) =>
        `<li class="card"><h2>${r.version === "Unreleased" ? "Unreleased" : `v${escapeHtml(r.version)}`}</h2>${r.date ? `<p class="muted small">Released ${escapeHtml(r.date)}</p>` : ""}<p>${r.groups.map((g) => `${g.count} ${escapeHtml(g.title.toLowerCase())}`).join(" · ")}</p><p>${r.url ? `<a href="${escapeHtml(r.url)}" rel="noopener noreferrer">Release notes on GitHub</a> · ` : ""}<a href="/changelog/#${githubSlug(r.version === "Unreleased" ? "Unreleased" : `${r.version}${r.date ? ` — ${r.date}` : ""}`)}">Changes</a></p></li>`,
    )
    .join("");
  const releasesPage = page({
    path: "/releases/",
    title: "Releases",
    description: "Jarvis releases, with links to their notes and changes.",
    nav: { order: 55 },
    body: `<div class="wrap page"><h1>Releases</h1><p class="lead">Each release is tagged on GitHub with hand-written notes. The full list of changes is in the <a href="/changelog/">changelog</a>.</p><ul class="grid">${cards}</ul></div>`,
    text: releases.map((r) => `v${r.version} ${r.date ?? ""}`).join(" "),
    headings: releases.map((r) => r.version),
  });
  return [releasesPage, changelogPage];
}

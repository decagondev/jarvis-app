// Status pages (S33): the plan from site/data/plan.json, quality from site/data/quality.json and the
// provider and engine matrix from the roadmap. The JSON files are snapshots refreshed by
// `pnpm site:snapshot`; the matrix is checked against the provider presets by a test.
import { Marked } from "marked";
import { escapeHtml, stripHtml } from "./markdown.mjs";

const pill = (text, cls = "") => `<span class="pill${cls ? ` ${cls}` : ""}">${escapeHtml(text)}</span>`;
const meter = (done, total, label) =>
  `<progress class="meter" max="${Math.max(total, 1)}" value="${done}" aria-label="${escapeHtml(label)}">${done} of ${total}</progress>`;
const tableWrap = (label, inner) =>
  `<div class="table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(label)}">${inner}</div>`;
const statusPill = (s) => pill(s, s === "Done" ? "pill-ok" : s === "In Progress" ? "pill-warn" : "");
const slicesOf = (wave) => wave.epics.flatMap((e) => e.slices);
const doneOf = (slices) => slices.filter((s) => s.status === "Done").length;
export const wavePath = (n) => `/plan/wave-${n}/`;

export function buildPlanPages(plan) {
  const waveByNumber = new Map(plan.waves.map((w) => [w.number, w]));
  const stageCards = plan.stages
    .map((st) => {
      const slices = st.waves.flatMap((n) => slicesOf(waveByNumber.get(n) ?? { epics: [] }));
      const done = doneOf(slices);
      const waves = st.waves.map((n) => `<a href="${wavePath(n)}">Wave ${n}</a>`).join(", ");
      return `<li class="card"><h3>${escapeHtml(st.name)}</h3>${
        slices.length
          ? `${meter(done, slices.length, `${st.name} progress`)}<p class="muted small">${done} of ${slices.length} slices · ${waves}</p>`
          : `<p class="muted small">Planning, before the first wave</p>`
      }<p><strong>Exit gate:</strong> ${escapeHtml(st.gate)}</p></li>`;
    })
    .join("");
  const waveCards = plan.waves
    .map((w) => {
      const slices = slicesOf(w);
      return `<li><a class="card" href="${wavePath(w.number)}"><h3>Wave ${w.number}: ${escapeHtml(w.name)}</h3>${meter(doneOf(slices), slices.length, `Wave ${w.number} progress`)}<p class="muted small">${doneOf(slices)} of ${slices.length} slices · ${w.epics.map((e) => e.id).join(", ")}</p><p>${escapeHtml(w.description)}</p></a></li>`;
    })
    .join("");
  const index = {
    path: "/plan/",
    title: "Plan",
    description: "Stages, waves, epics and slices, with each slice's status on the delivery board.",
    nav: { order: 15 },
    body: `<div class="wrap page"><h1>Plan</h1><p class="lead">The work is planned as stages (each with an exit gate), waves, epics and vertical slices. Every slice is a GitHub issue on the <em>Jarvis delivery</em> board. Board snapshot: ${escapeHtml(plan.snapshot)}.</p>
<h2>Stages</h2><ul class="grid">${stageCards}</ul>
<h2>Waves</h2><ul class="grid">${waveCards}</ul></div>`,
    text: `Plan stages waves ${plan.stages.map((s) => `${s.name} ${s.gate}`).join(" ")}`,
    headings: ["Stages", "Waves"],
  };
  const wavePages = plan.waves.map((w) => {
    const slices = slicesOf(w);
    const epics = w.epics
      .map((e) => {
        const rows = e.slices
          .map(
            (s) =>
              `<tr><th scope="row">${escapeHtml(s.id)}</th><td>${escapeHtml(s.title)}</td><td>${escapeHtml(s.size)}</td><td>${escapeHtml(s.priority)}</td><td>${statusPill(s.status)}</td><td>${
                s.url
                  ? `<a href="${escapeHtml(s.url)}" rel="noopener noreferrer" aria-label="Issue #${s.issue} for ${escapeHtml(s.id)} on GitHub">#${s.issue}</a>`
                  : "—"
              }</td></tr>`,
          )
          .join("");
        const heading = e.url
          ? `${escapeHtml(e.id)}: ${escapeHtml(e.title)} <a class="small" href="${escapeHtml(e.url)}" rel="noopener noreferrer" aria-label="Epic ${escapeHtml(e.id)}, issue #${e.issue} on GitHub">#${e.issue}</a>`
          : `${escapeHtml(e.id)}: ${escapeHtml(e.title)}`;
        return `<section><h2 id="${e.id.toLowerCase()}">${heading}</h2><p>${escapeHtml(e.goal)}</p>${tableWrap(
          `Slices in ${e.id}`,
          `<table><thead><tr><th scope="col">Slice</th><th scope="col">Title</th><th scope="col">Size</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Issue</th></tr></thead><tbody>${rows}</tbody></table>`,
        )}</section>`;
      })
      .join("");
    return {
      path: wavePath(w.number),
      title: `Wave ${w.number}: ${w.name}`,
      description: w.description,
      body: `<div class="wrap page"><p class="eyebrow"><a href="/plan/">Plan</a></p><h1>Wave ${w.number}: ${escapeHtml(w.name)}</h1><p class="lead">${escapeHtml(w.description)}</p>${meter(doneOf(slices), slices.length, `Wave ${w.number} progress`)}<p class="muted small">${doneOf(slices)} of ${slices.length} slices done (board snapshot ${escapeHtml(plan.snapshot)}).</p>${epics}</div>`,
      text: `Wave ${w.number} ${w.name} ${w.description} ${slices.map((s) => `${s.id} ${s.title}`).join(" ")}`,
      headings: w.epics.map((e) => `${e.id}: ${e.title}`),
    };
  });
  return [index, ...wavePages];
}

const AUDITS = [
  [
    "pnpm app:audit",
    "Signs up a throwaway account and drives the real app in Chrome at 1280 px light and 360 px dark: axe on every screen, keys never in the page, real provider key rejections, the SSRF refusal, streamed chat through the Worker to a fake provider, Stop reaching the provider, saved conversations, browser-direct models.",
  ],
  [
    "pnpm site:audit",
    "Every page of this site in Chrome in both themes at both widths: axe with colour contrast, no overflow, card links as single boxes, the theme toggle, search and the bug filters.",
  ],
  ["pnpm smoke", "Checks a running deployment: health, the database and the auth guard."],
];

export function buildQualityPage(q) {
  const stats = [
    [
      q.passed === q.total ? `${q.total}` : `${q.passed}/${q.total}`,
      q.passed === q.total ? "tests, all passing" : "tests passing",
    ],
    [q.files, "test files"],
    [q.contracts.reduce((n, c) => n + c.kinds.length, 0), "contract suite runs"],
    [q.gate.length, "steps in the gate"],
  ]
    .map(([v, k]) => `<li><div class="stat"><strong>${escapeHtml(v)}</strong><span>${escapeHtml(k)}</span></div></li>`)
    .join("");
  const layerRows = q.layers
    .map(
      (l) =>
        `<tr><th scope="row">${escapeHtml(l.name)}</th><td>${escapeHtml(l.how)}</td><td>${l.files}</td><td>${l.tests}</td></tr>`,
    )
    .join("");
  const kinds = [...new Set(q.contracts.flatMap((c) => c.kinds.map((k) => k.kind)))].sort();
  const contractRows = kinds
    .map(
      (kind) =>
        `<tr><th scope="row">${escapeHtml(kind)}</th>${q.contracts
          .map((c) => {
            const k = c.kinds.find((x) => x.kind === kind);
            return `<td>${k ? `✅ ${k.tests}` : "—"}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  return {
    path: "/quality/",
    title: "Quality",
    description:
      "How quality is proven: tests by layer, contract suites per adapter, the gate every change passes and the real-browser audits.",
    nav: { order: 35 },
    body: `<div class="wrap page"><h1>Quality</h1><p class="lead">How quality is proven. Every change passes the same gate locally and in CI, and the security-relevant checks are mutation-checked: the test is shown to fail without the guard. Snapshot: ${escapeHtml(q.snapshot)}, commit <code>${escapeHtml(q.commit)}</code>.</p>
<ul class="stats">${stats}</ul>
<h2>Tests by layer</h2>${tableWrap("Tests by layer", `<table><thead><tr><th scope="col">Layer</th><th scope="col">How it is tested</th><th scope="col">Files</th><th scope="col">Tests</th></tr></thead><tbody>${layerRows}</tbody></table>`)}
<h2>Contract suites per adapter</h2><p>One suite per port, run against every adapter that implements it, so a new provider cannot behave differently from the others. Numbers are the tests each run contains.</p>${tableWrap("Contract suites per adapter", `<table><thead><tr><th scope="col">Provider</th>${q.contracts.map((c) => `<th scope="col">${escapeHtml(c.port)}</th>`).join("")}</tr></thead><tbody>${contractRows}</tbody></table>`)}
<h2>The gate</h2><p><code>pnpm eval:gate</code> runs these in order and stops at the first failure. CI runs the same command on every pull request, and <code>main</code> only accepts green pull requests.</p><ol>${q.gate.map((g) => `<li>${escapeHtml(g)}</li>`).join("")}</ol>
<h2>Real-browser audits</h2><p>Layout, focus and real network behaviour are things jsdom cannot see, so these run in Chrome before merging and at each wave close-out.</p><dl class="audits">${AUDITS.map(([c, d]) => `<dt><code>${escapeHtml(c)}</code></dt><dd>${escapeHtml(d)}</dd>`).join("")}</dl></div>`,
    text: `Quality tests layers contract gate audits ${q.layers.map((l) => `${l.name} ${l.how}`).join(" ")}`,
    headings: ["Tests by layer", "Contract suites per adapter", "The gate", "Real-browser audits"],
  };
}

/** The roadmap's "Provider & Engine Matrix" table as rows of plain-text cells. */
export function parseMatrix(roadmapMarkdown) {
  const table = new Marked({ gfm: true })
    .lexer(roadmapMarkdown)
    .find((t) => t.type === "table" && t.header[0].text === "Provider / Engine");
  if (!table) throw new Error("docs/PRODUCT_ROADMAP.md has no Provider & Engine Matrix table");
  const inline = (cell) => new Marked().parseInline(cell.text);
  const text = (cell) => stripHtml(inline(cell)).replace(/\s+/g, " ").trim();
  return {
    header: table.header.map(text),
    rows: table.rows.map((r) => r.map(text)),
    // The roadmap is this repository's own (trusted) markdown, so its inline HTML is kept for display.
    html: table.rows.map((r) => r.map(inline)),
  };
}

/** Which slice delivers a capability for a row (for the shipped/planned marks). */
export function deliveringSlice(row, capability) {
  const name = row.toLowerCase();
  if (capability === "Chat") return name === "anthropic" ? "S10" : name === "ollama" ? "S12" : "S09";
  if (capability === "Models list") return "S08";
  if (capability === "STT") return name.startsWith("browser") ? "S13" : "S14";
  if (capability === "TTS") return name.startsWith("browser") ? "S15" : "S16";
  return null;
}

export function buildProvidersPage({ roadmapMarkdown, doneSlices }) {
  const { header, rows, html } = parseMatrix(roadmapMarkdown);
  const caps = ["Chat", "Models list", "STT", "TTS"];
  const body = rows
    .map((r, ri) => {
      const cells = r.slice(1).map((cell, i) => {
        const cap = header[i + 1];
        const raw = html[ri][i + 1];
        if (!caps.includes(cap) || cell === "—") return `<td>${raw}</td>`;
        const slice = deliveringSlice(r[0], cap);
        const mark = slice && doneSlices.has(slice) ? pill(`shipped ${slice}`, "pill-ok") : pill(`planned ${slice}`);
        // The pill replaces the tick; any note such as "(Whisper)" or "optional" stays.
        const note = raw.replace(/^✅\s*/, "").trim();
        return `<td>${mark}${note ? ` <span class="small">${note}</span>` : ""}</td>`;
      });
      return `<tr><th scope="row">${escapeHtml(r[0])}</th>${cells.join("")}</tr>`;
    })
    .join("");
  return {
    path: "/providers/",
    title: "Providers & voices",
    description:
      "Every model provider and speech engine Jarvis supports or plans to, what each can do, and what has shipped.",
    nav: { order: 25, title: "Providers" },
    body: `<div class="wrap page"><h1>Providers &amp; voices</h1><p class="lead">Every model provider and speech engine Jarvis supports or plans to, what each can do, and what has shipped. The target comes from the roadmap; a test keeps it in step with the provider presets in the code, and a cell is marked shipped when the slice that delivers it is complete in the devlog.</p>
${tableWrap("Provider and engine matrix", `<table><thead><tr>${header.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`)}
<h2>How a provider plugs in</h2><p>Each provider is a preset (plain data: base URL, auth style, capabilities, transports) plus adapters for the ports it implements. The OpenAI-compatible family shares one adapter. Ollama and custom servers can run <strong>through the server</strong> (a public or tunnelled address) or <strong>from this browser</strong>, for a server on your own computer. Every adapter passes the same contract suite; see <a href="/quality/">Quality</a>.</p></div>`,
    text: `Providers voices engines matrix ${rows.map((r) => r.join(" ")).join(" ")}`,
    headings: ["How a provider plugs in"],
  };
}

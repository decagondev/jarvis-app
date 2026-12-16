import { entryPath, pad, summarise } from "./devlog.mjs";
import { escapeHtml } from "./markdown.mjs";

const progress = (done, total, label) =>
  `<progress class="meter" max="${total}" value="${done}" aria-label="${escapeHtml(label)}">${done} of ${total}</progress>`;

export function buildHomePage({ devlog, pages, links = {}, quality }) {
  const { entries, waves, registers, stage, stages = [] } = devlog;
  const latest = entries[entries.length - 1];
  const sliceTotal = waves.reduce((n, w) => n + w.total, 0);
  const sliceDone = waves.reduce((n, w) => n + w.done, 0);
  const fixed = registers.bugs.filter((b) => ["resolved", "mitigated"].includes(b.bucket)).length;
  const stats = [
    [`${sliceDone}/${sliceTotal}`, "slices shipped", "/devlog/"],
    [(stage?.name ?? "").split(/\s+—\s+/)[0] || "n/a", "current stage", "/plan/"],
    ...(quality ? [[quality.total, "tests", "/quality/"]] : []),
    [`${fixed}/${registers.bugs.length}`, "bugs fixed", "/bugs/"],
    [`${waves.filter((w) => w.complete).length}/${waves.length}`, "waves complete", "/plan/"],
  ]
    .map(([v, k, href]) => `<li><a class="stat" href="${href}"><strong>${v}</strong><span>${k}</span></a></li>`)
    .join("");
  const waveCards = waves
    .map(
      (w) =>
        `<li class="card"><h3>Wave ${w.number}: ${escapeHtml(w.name)}</h3>${progress(w.done, w.total, `Wave ${w.number} progress`)}<p class="muted small">${w.done} of ${w.total} slices${w.complete ? " · complete" : ""}</p><p>${escapeHtml(w.description)}</p></li>`,
    )
    .join("");
  const waveByNumber = new Map(waves.map((w) => [w.number, w]));
  const stageCards = stages
    .filter((st) => st.waves.length)
    .map((st) => {
      const ws = st.waves.map((n) => waveByNumber.get(n)).filter(Boolean);
      const done = ws.reduce((n, w) => n + w.done, 0);
      const total = ws.reduce((n, w) => n + w.total, 0);
      const current = st.name === stage?.name;
      return `<li class="card${current ? " card-current" : ""}"><h3>${escapeHtml(st.name)}</h3>${progress(done, total, `${st.name} progress`)}<p class="muted small">${done} of ${total} slices${current ? " · current stage" : done === total && total ? " · complete" : ""}</p></li>`;
    })
    .join("");
  const explore = pages
    .filter((p) => p.nav && p.path !== "/")
    .sort((a, b) => a.nav.order - b.nav.order)
    .map(
      (p) =>
        `<li><a class="card" href="${p.path}"><h3>${escapeHtml(p.nav.title ?? p.title)}</h3><p>${escapeHtml(p.description)}</p></a></li>`,
    )
    .join("");
  const cta = [
    `<a class="btn btn-primary" href="/devlog/">Read the devlog</a>`,
    `<a class="btn" href="/plan/">See the plan</a>`,
    links.repo &&
      `<a class="btn btn-ghost" href="${escapeHtml(links.repo)}" rel="noopener noreferrer">Source on GitHub <span aria-hidden="true">↗</span></a>`,
  ]
    .filter(Boolean)
    .join("");
  return {
    path: "/",
    title: "Home",
    description:
      "Jarvis is a voice AI assistant with pluggable models and speech, built in the open one vertical slice at a time on Cloudflare.",
    nav: { order: 0 },
    body: `<section class="hero"><div class="wrap">
  <p class="eyebrow">Built in the open, one slice at a time</p>
  <h1>Jarvis</h1>
  <p class="lead">A voice AI assistant you talk to. Bring any model (OpenAI, Anthropic, OpenRouter, Groq, xAI, Ollama or your own API), choose how it listens and speaks, and follow every decision made along the way.</p>
  <div class="cta">${cta}</div>
</div></section>
<section class="section"><div class="wrap"><h2>Where it is now</h2><p class="lead">${escapeHtml(stage?.name ?? "")}</p><ul class="stats">${stats}</ul></div></section>
<section class="section"><div class="wrap"><h2>Latest from the devlog</h2>
<a class="card latest" href="${entryPath(latest.number)}"><span class="muted small">Entry ${pad(latest.number)} · ${latest.date}</span><h3>${escapeHtml(latest.title)}</h3><p>${escapeHtml(summarise(latest, 260))}</p></a></div></section>
<section class="section"><div class="wrap"><h2>Stages</h2><ul class="grid">${stageCards}</ul></div></section>
<section class="section"><div class="wrap"><h2>Waves</h2><ul class="grid">${waveCards}</ul></div></section>
<section class="section"><div class="wrap"><h2>Explore</h2><ul class="grid">${explore}</ul></div></section>`,
    text: `Jarvis voice AI assistant pluggable models speech Cloudflare ${waves.map((w) => w.name).join(" ")}`,
    headings: ["Where it is now", "Latest from the devlog", "Stages", "Waves", "Explore"],
  };
}

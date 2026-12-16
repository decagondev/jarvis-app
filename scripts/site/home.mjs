import { escapeHtml } from "./markdown.mjs";

/** Slices grouped by wave, in plan order, from scripts/github/slices.json. */
export function wavesFrom(slices) {
  return slices.milestones.map((m, i) => {
    const [, name = m.title] = m.title.split(/\s+—\s+/);
    return {
      number: i,
      name,
      description: m.description,
      slices: slices.slices.filter((s) => s.milestone === m.title).map((s) => s.id),
    };
  });
}

export function buildHomePage({ slices, pages, links = {} }) {
  const waves = wavesFrom(slices);
  const stats = [
    [waves.length, "waves"],
    [slices.epics.length, "epics"],
    [slices.slices.length, "vertical slices"],
    [7, "model providers"],
  ]
    .map(([v, k]) => `<li class="stat"><strong>${v}</strong><span>${k}</span></li>`)
    .join("");
  const waveCards = waves
    .map(
      (w) =>
        `<li class="card"><h3>Wave ${w.number}: ${escapeHtml(w.name)}</h3><p>${escapeHtml(w.description)}</p><p class="muted small">${w.slices.length} slices: ${w.slices.join(", ")}</p></li>`,
    )
    .join("");
  const explore = pages
    .filter((p) => p.nav && p.path !== "/")
    .sort((a, b) => a.nav.order - b.nav.order)
    .map(
      (p) =>
        `<li><a class="card" href="${p.path}"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.description)}</p></a></li>`,
    )
    .join("");
  const cta = [
    `<a class="btn btn-primary" href="/roadmap/">Read the roadmap</a>`,
    `<a class="btn" href="/engineering/">See the architecture</a>`,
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
<section class="section"><div class="wrap"><h2>The plan at a glance</h2><ul class="stats">${stats}</ul></div></section>
<section class="section"><div class="wrap"><h2>Waves</h2><ul class="grid">${waveCards}</ul></div></section>
<section class="section"><div class="wrap"><h2>Explore</h2><ul class="grid">${explore}</ul></div></section>`,
    text: `Jarvis voice AI assistant pluggable models speech Cloudflare ${waves.map((w) => w.name).join(" ")}`,
    headings: ["The plan at a glance", "Waves", "Explore"],
  };
}

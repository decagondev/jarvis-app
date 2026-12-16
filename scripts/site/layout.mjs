import { escapeHtml } from "./markdown.mjs";

export const SITE = {
  name: "Jarvis",
  tagline: "A voice AI assistant with pluggable models and speech, built one vertical slice at a time on Cloudflare.",
};

export const THEME_KEY = "jarvis-site-theme";

/**
 * Runs before first paint so a chosen theme never flashes. With no choice saved the page follows the
 * OS, exactly like the app (the shared tokens handle prefers-color-scheme).
 */
export const THEME_BOOT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

/**
 * @param {{ title: string, description?: string, path: string, body: string, nav: {title:string,path:string}[], date: string, version: string, external?: {app?:string,repo?:string,board?:string} }} p
 */
export function renderDocument({ title, description, path, body, nav, date, version, external = {}, feed = false }) {
  const full = path === "/" ? `${SITE.name}: build log` : `${title} · ${SITE.name}`;
  const desc = description || SITE.tagline;
  // The current section is the longest nav path that contains this page, so /engineering/decisions/0001/
  // marks Decisions, not Architecture as well.
  const current = nav
    .filter((n) => n.path === path || (n.path !== "/" && path.startsWith(n.path)))
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
  const links = nav
    .map((n) => {
      const here = n.path === current;
      return `<li><a href="${n.path}"${here ? ' aria-current="page"' : ""}>${escapeHtml(n.title)}</a></li>`;
    })
    .join("");
  const footerLinks = [
    external.app && `<a href="${escapeHtml(external.app)}" rel="noopener noreferrer">Live app</a>`,
    external.repo && `<a href="${escapeHtml(external.repo)}" rel="noopener noreferrer">GitHub repository</a>`,
    external.board && `<a href="${escapeHtml(external.board)}" rel="noopener noreferrer">Delivery board</a>`,
  ].filter(Boolean);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(full)}</title>
<meta name="description" content="${escapeHtml(desc)}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/site.css">${feed ? '\n<link rel="alternate" type="application/atom+xml" title="Jarvis devlog" href="/devlog/feed.xml">' : ""}
<script>${THEME_BOOT}</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/"><span class="brand-mark" aria-hidden="true"></span>${SITE.name}</a>
    <nav aria-label="Main"><ul class="nav-list">${links}</ul></nav>
    <div class="header-actions">
      <button type="button" class="btn btn-ghost" id="search-open" aria-haspopup="dialog">Search <kbd aria-hidden="true">/</kbd></button>
      <button type="button" class="btn btn-ghost" id="theme-toggle" aria-pressed="false">Dark theme</button>
    </div>
  </div>
</header>
<main id="main" tabindex="-1">
${body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <p><strong>${SITE.name}</strong> v${escapeHtml(version)} · built slice by slice, with every decision on the record.</p>
    ${footerLinks.length ? `<p>${footerLinks.join(" · ")}</p>` : ""}
    <p class="muted">Snapshot of the repository as of <time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>. Generated from the project's own docs, so it cannot drift from them.</p>
  </div>
</footer>
<dialog id="search-dialog" aria-labelledby="search-title">
  <form method="dialog" class="search-form" role="search">
    <h2 id="search-title" class="visually-hidden">Search the site</h2>
    <label for="search-input" class="visually-hidden">Search</label>
    <input id="search-input" type="search" autocomplete="off" placeholder="Search the devlog, bugs, roadmap, decisions…" spellcheck="false">
    <button class="btn btn-ghost" value="close">Close</button>
  </form>
  <p id="search-status" class="muted" role="status" aria-live="polite"></p>
  <ul id="search-results" class="search-results"></ul>
</dialog>
<script type="module" src="/assets/site.js"></script>
</body>
</html>
`;
}

// Page definitions. Each page is { path, title, description, body, text, headings, nav?, noindex?, file? }.
// S31 adds the devlog and bugs pages here.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildDevlogPages } from "./devlog.mjs";
import { buildHomePage } from "./home.mjs";
import { adrFiles, buildLinkRegistry, makeLinkResolver } from "./links.mjs";
import { escapeHtml, renderMarkdown, stripHtml } from "./markdown.mjs";
import { buildChangelogPages, buildDemosPage, buildGalleryPages, buildLatencyPage } from "./showcase.mjs";
import { buildPlanPages, buildProvidersPage, buildQualityPage } from "./status.mjs";

const ENGINEERING_DOCS = [
  { file: "docs/ARCHITECTURE.md", path: "/engineering/", title: "Architecture", nav: { order: 30 } },
  { file: "docs/METHODOLOGY.md", path: "/engineering/process/", title: "Process" },
  { file: "docs/TESTING.md", path: "/engineering/testing/", title: "Testing strategy" },
  { file: "docs/DEPLOYMENT.md", path: "/engineering/deployment/", title: "Deployment" },
  { file: "docs/OLLAMA.md", path: "/engineering/ollama/", title: "Local models (Ollama)" },
  { file: "docs/KNOWN_GAPS.md", path: "/engineering/known-gaps/", title: "Known gaps" },
  { file: "docs/SITE.md", path: "/engineering/site/", title: "This site" },
];

export const DEMO_NOTE =
  "Recorded by pnpm docs:screenshots in headless Chrome against the local Worker. A synthetic voice plays into a fake microphone, so the wake word detector and voice activity detection hear real speech, but the words are recognised by a script and answered by a stand-in model. The clips have no sound; the transcripts say what was heard and said.";

/** First paragraph of rendered markdown, as plain text, for the meta description. */
function firstParagraph(html, fallback) {
  const m = /<p>([\s\S]*?)<\/p>/.exec(html);
  const text = m ? stripHtml(m[1]) : fallback;
  return text.length > 200 ? `${text.slice(0, 197)}…` : text;
}

export function markdownPage({ root, file, path, title, nav, resolveLink, aside = "" }) {
  const md = readFileSync(resolve(root, file), "utf8");
  const { html, headings } = renderMarkdown(md, { resolveLink });
  return {
    path,
    title,
    description: firstParagraph(html, title),
    nav,
    body: `<div class="wrap page"><article class="prose">${html}</article>${aside}</div>`,
    text: stripHtml(html),
    headings: headings.map((h) => h.text),
  };
}

function decisionPages({ root, resolveLink }) {
  const pages = adrFiles(root).map((f) => {
    const p = markdownPage({
      root,
      file: `docs/adr/${f}`,
      path: `/engineering/decisions/${f.slice(0, 4)}/`,
      title: `ADR-${f.slice(0, 4)}`,
      resolveLink,
    });
    const h1 = /^# (.+)$/m.exec(readFileSync(resolve(root, `docs/adr/${f}`), "utf8"));
    return { ...p, title: h1 ? h1[1].replace(/^ADR-\d{4}:\s*/, "") : p.title, number: f.slice(0, 4) };
  });
  const list = pages
    .map(
      (p) =>
        `<li><a class="card" href="${p.path}"><span class="pill">ADR-${p.number}</span><h2>${escapeHtml(p.title)}</h2></a></li>`,
    )
    .join("");
  const index = {
    path: "/engineering/decisions/",
    title: "Decisions",
    description: "Architecture decision records: what was decided, why, and what it costs.",
    nav: { order: 40 },
    body: `<div class="wrap page"><h1>Decisions</h1><p class="lead">Architecture decision records: what was decided, why, and what it costs. Each one is a file in <code>docs/adr/</code>.</p><ul class="grid">${list}</ul></div>`,
    text: pages.map((p) => p.title).join(" "),
    headings: [],
  };
  return [index, ...pages];
}

/** @param {{ root: string, links?: Record<string,string> }} ctx */
export function buildPages({ root, links = {} }) {
  const resolveLink = makeLinkResolver(buildLinkRegistry(root));
  const read = (f) => readFileSync(resolve(root, f), "utf8");
  const slices = JSON.parse(read("scripts/github/slices.json"));
  const devlog = buildDevlogPages({
    devlogMarkdown: read("docs/DEVLOG.md"),
    registerMarkdown: read("docs/BUGS_AND_MITIGATIONS.md"),
    roadmapMarkdown: read("docs/PRODUCT_ROADMAP.md"),
    slicesJson: slices,
    resolveLink,
    links,
  });

  const roadmap = markdownPage({
    root,
    file: "docs/PRODUCT_ROADMAP.md",
    path: "/roadmap/",
    title: "Roadmap",
    nav: { order: 20 },
    resolveLink,
  });
  // Every engineering page links to the others, so pages outside the header navigation are one click away.
  const notes = [...ENGINEERING_DOCS, { path: "/engineering/decisions/", title: "Decisions" }];
  const related = (current) =>
    `<nav class="related" aria-label="Engineering notes"><h2>Engineering notes</h2><ul>${notes
      .map(
        (d) =>
          `<li><a href="${d.path}"${d.path === current ? ' aria-current="page"' : ""}>${escapeHtml(d.title)}</a></li>`,
      )
      .join("")}</ul></nav>`;
  const engineering = ENGINEERING_DOCS.map((d) => markdownPage({ root, ...d, resolveLink, aside: related(d.path) }));
  const plan = JSON.parse(read("site/data/plan.json"));
  const quality = JSON.parse(read("site/data/quality.json"));
  const doneSlices = new Set(devlog.entries.filter((e) => e.completed).flatMap((e) => e.slices));
  const status = [
    ...buildPlanPages(plan),
    buildQualityPage(quality),
    buildProvidersPage({ roadmapMarkdown: read("docs/PRODUCT_ROADMAP.md"), doneSlices }),
  ];
  // S35: the showcase, from files other commands write (docs:screenshots, changelog), each optional.
  const json = (f) => (existsSync(resolve(root, f)) ? JSON.parse(read(f)) : null);
  const screens = json("docs/screenshots/index.json");
  const demos = json("docs/demos/index.json");
  const latency = json("site/data/latency.json");
  const showcase = [
    ...(screens?.length ? buildGalleryPages(screens) : []),
    ...(demos?.length ? [buildDemosPage(demos, DEMO_NOTE)] : []),
    ...(latency ? [buildLatencyPage(latency)] : []),
    ...(existsSync(resolve(root, "CHANGELOG.md"))
      ? buildChangelogPages({ changelog: read("CHANGELOG.md"), resolveLink })
      : []),
  ];
  const content = [
    ...devlog.pages,
    roadmap,
    ...status,
    ...showcase,
    ...engineering,
    ...decisionPages({ root, resolveLink }),
  ];

  const notFound = {
    path: "/404.html",
    file: "404.html",
    title: "Page not found",
    description: "That page does not exist.",
    noindex: true,
    body: `<div class="wrap page"><h1>Page not found</h1><p class="lead">That page does not exist. Try the <a href="/">home page</a>, or search with <kbd>/</kbd>.</p></div>`,
    text: "",
    headings: [],
  };

  const home = buildHomePage({ devlog, pages: content, links, quality });
  return { pages: [home, ...content, notFound], devlog, resolveLink };
}

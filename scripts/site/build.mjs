// Static site generator: repo markdown and data in, plain HTML/CSS/JS out (`site-dist/`).
// Deliberately dependency-light: Node built-ins plus `marked` (ADR-0006).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildFeed } from "./devlog.mjs";
import { buildHeadersFile } from "./headers.mjs";
import { renderDocument } from "./layout.mjs";
import { DIAGRAM_DIR, missingDiagrams } from "./mermaid.mjs";
import { buildPages } from "./pages.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const TOKENS_FILE = "src/client/styles/tokens.css";

/** The date of the last commit, so the same commit always builds the same site. */
function snapshotDate(root) {
  if (process.env.SITE_DATE) return process.env.SITE_DATE;
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cs"], { cwd: root, encoding: "utf8" }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {}
  return new Date().toISOString().slice(0, 10);
}

/** The app's design tokens followed by the site's own styles: one palette for both. */
export function buildStylesheet(root) {
  const tokens = readFileSync(resolve(root, TOKENS_FILE), "utf8");
  const site = readFileSync(resolve(root, "site/assets/site.css"), "utf8");
  return `/* Generated: ${TOKENS_FILE} + site/assets/site.css */\n${tokens}\n${site}`;
}

export function buildSite({ root = ROOT, outDir = resolve(root, "site-dist"), date = snapshotDate(root) } = {}) {
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const linksFile = resolve(root, "site/data/links.json");
  const links = existsSync(linksFile) ? JSON.parse(readFileSync(linksFile, "utf8")) : {};
  const missing = missingDiagrams(root);
  if (missing.length) {
    throw new Error(
      `${missing.length} Mermaid diagram(s) have no rendered SVG (first in ${missing[0].file}). Run pnpm site:diagrams and commit site/diagrams/.`,
    );
  }
  const { pages, devlog, resolveLink } = buildPages({ root, links });
  const nav = pages
    .filter((p) => p.nav)
    .sort((a, b) => a.nav.order - b.nav.order)
    .map((p) => ({ title: p.nav.title ?? p.title, path: p.path }));

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  for (const p of pages) {
    const html = renderDocument({ ...p, nav, date, version: pkg.version, external: links });
    const target = join(outDir, p.file ?? join(p.path.replace(/^\//, ""), "index.html"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html);
  }

  cpSync(resolve(root, "site/assets"), join(outDir, "assets"), { recursive: true });
  writeFileSync(join(outDir, "assets/site.css"), buildStylesheet(root));
  // S35: screenshots and demo clips for the gallery, tour and demos pages.
  for (const [from, to] of [
    ["docs/screenshots", "assets/screenshots"],
    ["docs/demos", "assets/demos"],
  ]) {
    if (existsSync(resolve(root, from)))
      cpSync(resolve(root, from), join(outDir, to), {
        recursive: true,
        filter: (src) => !src.endsWith(".json") && !src.endsWith(".csv"),
      });
  }
  if (existsSync(resolve(root, DIAGRAM_DIR))) {
    cpSync(resolve(root, DIAGRAM_DIR), join(outDir, "assets/diagrams"), { recursive: true });
  }

  const searchIndex = pages
    .filter((p) => !p.noindex)
    .flatMap((p) => [
      { title: p.title, url: p.path, text: p.text.slice(0, 12000), headings: p.headings },
      ...(p.searchEntries ?? []),
    ]);
  writeFileSync(join(outDir, "search-index.json"), JSON.stringify(searchIndex));
  if (!links.site) throw new Error('site/data/links.json needs a "site" address for the Atom feed\'s absolute links');
  writeFileSync(join(outDir, "_headers"), buildHeadersFile());
  writeFileSync(join(outDir, "devlog/feed.xml"), buildFeed({ entries: devlog.entries, site: links.site, resolveLink }));

  return { pages, nav, outDir, date };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pages, outDir, date } = buildSite();
  console.log(`Built ${pages.length} pages into ${outDir} (snapshot ${date}).`);
}

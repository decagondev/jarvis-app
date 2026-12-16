// Mermaid diagrams in the docs. GitHub renders ```mermaid blocks itself; the site uses SVGs rendered
// once by `pnpm site:diagrams` and committed, because the site's CSP allows no third-party or inline
// script and the Mermaid runtime injects both. Each diagram is keyed by a hash of its source, so an
// edited diagram has no SVG until it is re-rendered, and the build says so.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const DIAGRAM_DIR = "site/diagrams";
export const THEMES = ["light", "dark"];

export const diagramHash = (source) => createHash("sha256").update(source.trim()).digest("hex").slice(0, 12);
export const diagramFile = (source, theme) => `${diagramHash(source)}-${theme}.svg`;

/** `accTitle:` / `accDescr:` lines: the alt text and caption. */
export function diagramText(source) {
  const title = /^\s*accTitle:\s*(.+)$/m.exec(source)?.[1]?.trim() ?? "Diagram";
  const description = /^\s*accDescr:\s*(.+)$/m.exec(source)?.[1]?.trim() ?? "";
  return { title, description };
}

/** Every ```mermaid block in the markdown under `docs/`. */
export function findDiagrams(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      const rel = join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".md")) {
        const md = readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");
        for (const m of md.matchAll(/^```mermaid\n([\s\S]*?)^```/gm)) out.push({ file: rel, source: m[1] });
      }
    }
  };
  walk("docs");
  return out;
}

/** Diagrams that have no rendered SVG for some theme. */
export function missingDiagrams(root) {
  return findDiagrams(root).filter((d) =>
    THEMES.some((t) => !existsSync(resolve(root, DIAGRAM_DIR, diagramFile(d.source, t)))),
  );
}

/** Mermaid theme variables from the app's tokens, so diagrams match the site in both themes. */
export function themeVariables(tokensCss, theme) {
  const block =
    theme === "light"
      ? /:root\s*\{([\s\S]*?)\}/.exec(tokensCss)?.[1]
      : /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/.exec(tokensCss)?.[1];
  const v = (name) => new RegExp(`--jv-${name}:\\s*([^;]+);`).exec(block ?? "")?.[1]?.trim();
  return {
    background: v("surface"),
    primaryColor: v("surface-2"),
    primaryTextColor: v("text"),
    primaryBorderColor: v("accent"),
    secondaryColor: v("accent-soft"),
    tertiaryColor: v("surface"),
    lineColor: v("text-muted"),
    textColor: v("text"),
    mainBkg: v("surface-2"),
    nodeBorder: v("accent"),
    clusterBkg: v("surface"),
    clusterBorder: v("border"),
    titleColor: v("text"),
    edgeLabelBackground: v("surface"),
    actorBkg: v("surface-2"),
    actorBorder: v("accent"),
    actorTextColor: v("text"),
    actorLineColor: v("border"),
    signalColor: v("text"),
    signalTextColor: v("text"),
    labelBoxBkgColor: v("surface-2"),
    labelBoxBorderColor: v("accent"),
    labelTextColor: v("text"),
    loopTextColor: v("text"),
    noteBkgColor: v("accent-soft"),
    noteTextColor: v("text"),
    noteBorderColor: v("accent"),
    activationBkgColor: v("accent-soft"),
    sequenceNumberColor: v("surface"),
    stateLabelColor: v("text"),
    transitionColor: v("text-muted"),
    transitionLabelColor: v("text"),
    stateBkg: v("surface-2"),
    labelColor: v("text"),
    compositeBackground: v("surface"),
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    fontSize: "15px",
  };
}

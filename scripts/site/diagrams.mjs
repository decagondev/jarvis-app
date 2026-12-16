// `pnpm site:diagrams`: renders every ```mermaid block in docs/ to light and dark SVGs in site/diagrams/
// with the installed Chrome or Edge, and removes SVGs no diagram uses any more. Commit the result.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { ROOT, TOKENS_FILE } from "./build.mjs";
import { DIAGRAM_DIR, diagramFile, findDiagrams, THEMES, themeVariables } from "./mermaid.mjs";

const require = createRequire(import.meta.url);

async function launch() {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {}
  }
  throw new Error("Neither Chrome nor Edge could be launched.");
}

const diagrams = findDiagrams(ROOT);
const tokens = readFileSync(resolve(ROOT, TOKENS_FILE), "utf8");
const outDir = resolve(ROOT, DIAGRAM_DIR);
mkdirSync(outDir, { recursive: true });

const browser = await launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><html><body></body></html>");
await page.addScriptTag({ path: require.resolve("mermaid/dist/mermaid.min.js") });

const wanted = new Set();
for (const d of diagrams) {
  for (const theme of THEMES) {
    const file = diagramFile(d.source, theme);
    wanted.add(file);
    const svg = await page.evaluate(
      async ({ source, vars, id }) => {
        const m = globalThis.mermaid;
        m.initialize({
          startOnLoad: false,
          theme: "base",
          themeVariables: vars,
          securityLevel: "strict",
          // SVG text, not HTML labels: the file is shown through <img>, where foreignObject is unreliable.
          htmlLabels: false,
          flowchart: { htmlLabels: false, curve: "basis", padding: 12, wrappingWidth: 240 },
          sequence: { mirrorActors: false, useMaxWidth: false },
          state: { useMaxWidth: false },
        });
        const { svg } = await m.render(id, source);
        return svg;
      },
      { source: d.source, vars: themeVariables(tokens, theme), id: `d${file.replace(/\W/g, "")}` },
    );
    writeFileSync(resolve(outDir, file), `${svg.trim()}\n`);
    console.log(`  ${file}  (${d.file})`);
  }
}
await browser.close();

for (const f of readdirSync(outDir)) {
  if (f.endsWith(".svg") && !wanted.has(f)) {
    rmSync(resolve(outDir, f));
    console.log(`  removed stale ${f}`);
  }
}
console.log(`Rendered ${diagrams.length} diagram(s) into ${DIAGRAM_DIR}.`);

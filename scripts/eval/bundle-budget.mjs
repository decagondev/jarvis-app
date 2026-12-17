// Bundle budget (S37): the JavaScript and CSS a visitor downloads before anything is lazy-loaded must stay
// small. Two budgets, in gzipped bytes: the entry the sign-in page loads, and the signed-in shell chunk every
// signed-in visit loads next. Heavy features (highlighting, diagrams, maths, voice models) load on demand.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// S41 raised the shell from 76 to 80 kB for natural speech (about 4 kB: text normalisation, spoken notes and the
// block-aware chunker), deliberately: it runs on every spoken reply, so it isn't worth loading on demand.
// S44 raised it to 82 kB for attachments (about 1.5 kB): the composer's attach button, paste and drop, and sending
// files with a turn. The file checks, downscaling, vision table, chips and thumbnails all load on demand.
export const BUDGETS = { entry: 136_000, shell: 82_000 };

const gz = (file) => gzipSync(readFileSync(file)).length;

/** The gzipped size of the entry's scripts and styles (from index.html) and of the AppShell chunk. */
export function measure(distDir) {
  const html = readFileSync(path.join(distDir, "index.html"), "utf8");
  const entryFiles = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
  const shellFile = readdirSync(path.join(distDir, "assets")).find((f) => /^AppShell-.*\.js$/.test(f));
  if (!entryFiles.length || !shellFile) throw new Error("bundle budget: entry or AppShell chunk not found");
  return {
    entry: entryFiles.reduce((n, f) => n + gz(path.join(distDir, f)), 0),
    shell: gz(path.join(distDir, "assets", shellFile)),
  };
}

/** Lines describing each budget, and whether any is exceeded. */
export function checkBudget(sizes, budgets = BUDGETS) {
  const lines = Object.entries(budgets).map(([name, max]) => {
    const size = sizes[name];
    return { name, size, max, ok: size <= max };
  });
  return { ok: lines.every((l) => l.ok), lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { ok, lines } = checkBudget(measure(path.resolve("dist/client")));
  for (const l of lines)
    console.log(
      `${l.ok ? "ok  " : "OVER"} ${l.name}: ${(l.size / 1000).toFixed(1)} kB gzipped (budget ${l.max / 1000} kB)`,
    );
  if (!ok) process.exit(1);
}

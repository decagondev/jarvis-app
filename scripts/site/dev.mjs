// `pnpm site:dev`: build, serve site-dist/ on http://localhost:4321 and rebuild when sources change.
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { buildSite, ROOT, TOKENS_FILE } from "./build.mjs";
import { headersFor, parseHeaders } from "./headers.mjs";

const PORT = Number(process.env.PORT || 4321);
const OUT = resolve(ROOT, "site-dist");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".xml": "application/atom+xml; charset=utf-8",
};

/** Maps a URL path to a file inside `out`, or null when it would escape it (path traversal). */
export function resolveFile(urlPath, outDir = OUT) {
  const out = resolve(outDir); // normalise separators: on Windows "C:/x" and "C:\x" must compare equal
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const file = resolve(out, normalize(decoded).replace(/^([/\\])+/, ""));
  if (file !== out && !file.startsWith(out + sep)) return null;
  if (existsSync(file) && statSync(file).isDirectory()) return join(file, "index.html");
  return file;
}

export function serve(port = PORT, out = OUT) {
  return createServer((req, res) => {
    let file = resolveFile(req.url ?? "/", out);
    let status = 200;
    if (!file || !existsSync(file)) {
      file = join(out, "404.html");
      status = 404;
    }
    // The production headers (CSP and friends) from _headers, except caching: dev always serves the latest build.
    const rulesFile = join(out, "_headers");
    const extra = existsSync(rulesFile)
      ? headersFor((req.url ?? "/").split(/[?#]/)[0], parseHeaders(readFileSync(rulesFile, "utf8")))
      : {};
    delete extra["Cache-Control"];
    res.writeHead(status, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
      ...extra,
    });
    res.end(readFileSync(file));
  }).listen(port, "127.0.0.1");
}

if (process.argv[1]?.endsWith("dev.mjs")) {
  buildSite();
  serve();
  console.log(`Site on http://localhost:${PORT}  (rebuilds when docs, site, scripts/site or the tokens change)`);
  let timer;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        console.log(`Rebuilt ${buildSite().pages.length} pages.`);
      } catch (e) {
        console.error("Rebuild failed:", e.message);
      }
    }, 150);
  };
  for (const dir of ["docs", "site", "scripts/site"]) watch(resolve(ROOT, dir), { recursive: true }, rebuild);
  watch(resolve(ROOT, TOKENS_FILE), rebuild);
}

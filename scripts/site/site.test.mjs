// @vitest-environment jsdom
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import axe from "axe-core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { search } from "../../site/assets/search.js";
import { buildSite, buildStylesheet, TOKENS_FILE } from "./build.mjs";
import { resolveFile } from "./dev.mjs";
import { THEME_KEY } from "./layout.mjs";
import { buildLinkRegistry, makeLinkResolver } from "./links.mjs";
import { githubSlug, renderMarkdown, stripHtml } from "./markdown.mjs";

// These tests build the whole site and run axe over every page; shared CI runners are slower than a laptop.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ROOT = resolve(import.meta.dirname, "../..");
let out;
let site;

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const htmlFiles = () => walk(out).filter((f) => f.endsWith(".html"));
const rel = (f) => f.slice(out.length).replace(/\\/g, "/");
const read = (f) => readFileSync(join(out, f), "utf8");

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "jarvis-site-"));
  site = buildSite({ root: ROOT, outDir: out, date: "2026-12-16" });
});

describe("build output", () => {
  it("writes the pages, assets and a search index", () => {
    for (const f of [
      "index.html",
      "roadmap/index.html",
      "engineering/index.html",
      "engineering/process/index.html",
      "engineering/decisions/index.html",
      "engineering/decisions/0001/index.html",
      "404.html",
      "assets/site.css",
      "assets/site.js",
      "assets/search.js",
      "assets/favicon.svg",
      "search-index.json",
    ])
      expect(existsSync(join(out, f)), f).toBe(true);
  });

  it("gives every ADR in docs/adr a page", () => {
    const adrs = readdirSync(join(ROOT, "docs/adr")).filter((f) => /^\d{4}-/.test(f));
    expect(adrs.length).toBeGreaterThanOrEqual(5);
    for (const f of adrs)
      expect(existsSync(join(out, "engineering/decisions", f.slice(0, 4), "index.html")), f).toBe(true);
  });

  it("is deterministic for the same inputs", () => {
    const again = mkdtempSync(join(tmpdir(), "jarvis-site-"));
    buildSite({ root: ROOT, outDir: again, date: "2026-12-16" });
    for (const f of ["index.html", "roadmap/index.html", "search-index.json", "assets/site.css"])
      expect(readFileSync(join(again, f), "utf8"), f).toBe(read(f));
  });

  it("puts the snapshot date and version in every page footer", () => {
    for (const f of htmlFiles()) {
      const html = readFileSync(f, "utf8");
      expect(html, rel(f)).toContain('<time datetime="2026-12-16">2026-12-16</time>');
      expect(html).toMatch(/Jarvis<\/strong> v\d+\.\d+\.\d+/);
    }
  });

  it("marks the current section in the navigation", () => {
    expect(read("roadmap/index.html")).toMatch(/<a href="\/roadmap\/" aria-current="page">Roadmap<\/a>/);
    expect(read("index.html")).toMatch(/<a href="\/" aria-current="page">Home<\/a>/);
    expect(read("engineering/decisions/0002/index.html")).toMatch(
      /<a href="\/engineering\/decisions\/" aria-current="page">Decisions<\/a>/,
    );
  });

  it("marks at most one navigation link as current on every page", () => {
    for (const f of htmlFiles()) {
      const nav = /<nav aria-label="Main">[\s\S]*?<\/nav>/.exec(readFileSync(f, "utf8"))[0];
      expect(nav.match(/aria-current/g)?.length ?? 0, rel(f)).toBeLessThanOrEqual(1);
    }
    expect(read("engineering/decisions/index.html")).not.toMatch(/<a href="\/engineering\/" aria-current/);
    expect(read("engineering/process/index.html")).toMatch(/<a href="\/engineering\/" aria-current="page">/);
  });

  it("keeps the 404 page out of the search index and navigation", () => {
    const index = JSON.parse(read("search-index.json"));
    expect(index.map((e) => e.url)).not.toContain("/404.html");
    expect(site.nav.map((n) => n.path)).not.toContain("/404.html");
  });
});

describe("links", () => {
  it("every internal link, image and script resolves, including #anchors", () => {
    const idsOf = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const problems = [];
    for (const f of htmlFiles()) {
      const html = readFileSync(f, "utf8");
      for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
        const url = m[1].replace(/&amp;/g, "&");
        if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) continue;
        const [path, hash] = url.split("#");
        const target = path ? resolveFile(path, out) : f;
        if (!target || !existsSync(target)) {
          problems.push(`${rel(f)} -> ${url} (missing file)`);
          continue;
        }
        if (hash && target.endsWith(".html") && !idsOf(readFileSync(target, "utf8")).has(hash))
          problems.push(`${rel(f)} -> ${url} (missing anchor)`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("never links to a repository markdown file", () => {
    for (const f of htmlFiles()) expect(readFileSync(f, "utf8"), rel(f)).not.toMatch(/href="[^"]*\.md[#"]/);
  });

  it("maps doc and ADR links to site pages", () => {
    const resolveLink = makeLinkResolver(buildLinkRegistry(ROOT));
    expect(resolveLink("ARCHITECTURE.md#ports")).toBe("/engineering/#ports");
    expect(resolveLink("docs/adr/0003-encrypted-provider-secrets.md")).toBe("/engineering/decisions/0003/");
    expect(resolveLink("0005-ollama-reachability-and-ssrf.md")).toBe("/engineering/decisions/0005/");
    expect(resolveLink("../src/worker/index.ts")).toBeNull();
  });
});

describe("structure and accessibility", () => {
  it("every page has a lang, a title, a viewport, a skip link, landmarks and exactly one h1", () => {
    for (const f of htmlFiles()) {
      const html = readFileSync(f, "utf8");
      expect(html, rel(f)).toContain('<html lang="en"');
      expect(html).toMatch(/<title>[^<]+<\/title>/);
      expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
      expect(html).toContain('<a class="skip-link" href="#main">');
      expect(html).toContain('<main id="main"');
      expect(html).toContain('<nav aria-label="Main">');
      expect(html.match(/<h1[\s>]/g)?.length, `${rel(f)} h1 count`).toBe(1);
    }
  });

  it("passes axe (WCAG A/AA and best practice, contrast covered by the token test) on every page", async () => {
    for (const f of htmlFiles()) {
      const html = readFileSync(f, "utf8");
      document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>[\s\S]*$/i, "");
      document.documentElement.lang = "en";
      const results = await axe.run(document, {
        rules: { "color-contrast": { enabled: false } },
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
      });
      const found = results.violations.map(
        (v) => `${rel(f)}: ${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`,
      );
      expect(found).toEqual([]);
    }
  });

  it("applies a saved theme before the body paints", () => {
    for (const f of htmlFiles()) {
      const html = readFileSync(f, "utf8");
      const boot = html.indexOf(THEME_KEY);
      expect(boot, rel(f)).toBeGreaterThan(-1);
      expect(boot).toBeLessThan(html.indexOf("<body"));
    }
  });
});

describe("shared design tokens", () => {
  const tokens = readFileSync(join(ROOT, TOKENS_FILE), "utf8");
  const siteCss = readFileSync(join(ROOT, "site/assets/site.css"), "utf8");

  it("ships the app's tokens file ahead of the site styles", () => {
    const css = buildStylesheet(ROOT);
    expect(css).toContain(tokens);
    expect(css.indexOf(tokens)).toBeLessThan(css.indexOf(siteCss));
    expect(read("assets/site.css")).toBe(css);
  });

  it("uses no literal colours, so the token contrast test covers every colour on the site", () => {
    const noComments = siteCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(noComments.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|(?<![\w-])(white|black)(?![\w-])/gi) ?? []).toEqual(
      [],
    );
  });

  it("only references tokens that exist", () => {
    const defined = new Set([...tokens.matchAll(/(--jv-[a-z0-9-]+):/g)].map((m) => m[1]));
    const used = [...new Set([...siteCss.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]))];
    expect(used.filter((v) => !defined.has(v))).toEqual([]);
  });
});

describe("theme toggle and search script", () => {
  async function loadPage(osDark) {
    const html = read("index.html");
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>[\s\S]*$/i, "");
    document.documentElement.removeAttribute("data-theme");
    localStorage.clear();
    window.matchMedia = () => ({ matches: osDark, addEventListener() {} });
    vi.resetModules();
    await import("../../site/assets/site.js");
    return document.getElementById("theme-toggle");
  }

  it("follows the OS until the reader chooses, then remembers the choice", async () => {
    const toggle = await loadPage(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    toggle.click();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    toggle.click();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("starts unpressed on a light OS", async () => {
    const toggle = await loadPage(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("markdown rendering", () => {
  it("gives headings GitHub-style ids and de-duplicates repeats", () => {
    const { html, headings } = renderMarkdown("# Same\n\n## Same\n\n## Other & more\n\n## Wave 0 — Foundation");
    expect(headings.map((h) => h.id)).toEqual(["same", "same-1", "other--more", "wave-0--foundation"]);
    expect(html).toContain('<h2 id="same-1">');
    expect(githubSlug("ADR-0005: Ollama")).toBe("adr-0005-ollama");
  });

  it("renders unmapped relative links as plain text and rewrites mapped ones", () => {
    const resolveLink = makeLinkResolver({ "ARCHITECTURE.md": "/engineering/" });
    const { html } = renderMarkdown("[a](ARCHITECTURE.md#x) and [b](OTHER.md) and [c](https://e.com) and [d](#top)", {
      resolveLink,
    });
    expect(html).toContain('<a href="/engineering/#x">a</a>');
    expect(html).not.toContain("OTHER.md");
    expect(html).toContain('<a href="https://e.com" rel="noopener noreferrer">c</a>');
    expect(html).toContain('<a href="#top">d</a>');
  });

  it("wraps tables and code in focusable scroll regions and scopes header cells", () => {
    const { html } = renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```");
    expect(html).toContain('class="table-wrap" tabindex="0" role="region"');
    expect(html).toContain('<th scope="col">A</th>');
    expect(html).toContain('<pre tabindex="0" role="region" aria-label="Code sample 1 (ts)">');
  });

  it("escapes generated attributes and strips tags for search text", () => {
    const { html } = renderMarkdown('![x "y"](a.png)');
    expect(html).toContain('alt="x &quot;y&quot;"');
    expect(stripHtml("<p>a &amp; <b>b</b></p><script>bad()</script>")).toBe("a & b");
  });
});

describe("search", () => {
  const index = [
    {
      title: "Architecture",
      url: "/engineering/",
      text: "Ports and adapters with a per-request container",
      headings: ["Providers"],
    },
    { title: "Roadmap", url: "/roadmap/", text: "Waves of vertical slices for voice", headings: [] },
    { title: "Decisions", url: "/engineering/decisions/", text: "Encrypted provider secrets", headings: ["Ports"] },
  ];
  it("requires every word to match and ranks titles above headings above body", () => {
    expect(search(index, "ports container").map((r) => r.entry.url)).toEqual(["/engineering/"]);
    expect(search(index, "ports").map((r) => r.entry.url)).toEqual(["/engineering/decisions/", "/engineering/"]);
    expect(search(index, "road")[0].entry.url).toBe("/roadmap/");
  });
  it("returns nothing for an empty or unmatched query", () => {
    expect(search(index, "   ")).toEqual([]);
    expect(search(index, "zzzz")).toEqual([]);
  });
  it("finds content in the real built index", () => {
    const real = JSON.parse(read("search-index.json"));
    expect(search(real, "ollama").length).toBeGreaterThan(0);
    expect(search(real, "eval gate").length).toBeGreaterThan(0);
  });
});

describe("dev server file resolution", () => {
  it("serves directory indexes and refuses path traversal", () => {
    expect(resolveFile("/roadmap/", out)).toBe(join(out, "roadmap", "index.html"));
    expect(resolveFile("/roadmap/?q=1", out)).toBe(join(out, "roadmap", "index.html"));
    // An output path written with forward slashes (normal on Windows) must still serve files.
    expect(resolveFile("/", out.replace(/\\/g, "/"))).toBe(join(out, "index.html"));
    for (const attack of ["/../package.json", "/%2e%2e/%2e%2e/package.json", "/..\\..\\package.json", "/%E0%A4%A"]) {
      const file = resolveFile(attack, out);
      expect(file === null || file.startsWith(out), attack).toBe(true);
    }
    const sibling = resolveFile(`/../${out.split(/[\\/]/).pop()}-evil/x`, out);
    expect(sibling === null || sibling.startsWith(join(out, "/")), "sibling folder").toBe(true);
  });
});

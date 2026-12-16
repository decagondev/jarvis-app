// `pnpm site:audit`: a real-browser check of the built site, using the installed Chrome (or Edge).
// Runs axe on every page in both themes at desktop and phone width (including colour contrast, which
// jsdom cannot check) under the production Content-Security-Policy (a violation is a console error),
// looks for horizontal overflow, then exercises the theme toggle, search, the
// register filters, devlog navigation and the feed.
// `--shots <dir>` also saves a screenshot of every page in every theme and width, for a human look.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { buildSite, ROOT } from "./build.mjs";
import { serve } from "./dev.mjs";
import { THEME_KEY } from "./layout.mjs";

const require = createRequire(import.meta.url);
const axeSource = require("axe-core").source;
const PORT = Number(process.env.AUDIT_PORT || 4399);
const base = `http://127.0.0.1:${PORT}`;
const shotsArg = process.argv.indexOf("--shots");
const shotsDir = shotsArg > 0 ? resolve(process.argv[shotsArg + 1]) : null;
const WIDTHS = [1280, 360];

async function launch() {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {}
  }
  throw new Error("Neither Chrome nor Edge could be launched.");
}

const failures = [];
const check = (ok, what) => {
  console.log(`  ${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};
const slug = (path) => path.replace(/^\/|\/$/g, "").replace(/[/.]/g, "-") || "home";

const outDir = resolve(ROOT, "site-dist");
const { pages } = buildSite({ root: ROOT, outDir });
const server = serve(PORT, outDir);
const browser = await launch();
if (shotsDir) mkdirSync(shotsDir, { recursive: true });
try {
  for (const theme of ["light", "dark"]) {
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 } });
      await ctx.addInitScript(([key, t]) => localStorage.setItem(key, t), [THEME_KEY, theme]);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      console.log(`\n${theme} @ ${width}px`);
      for (const p of pages) {
        await page.goto(base + p.path, { waitUntil: "networkidle" });
        await page.evaluate(axeSource);
        const result = await page.evaluate(() => window.axe.run(document));
        const bad = result.violations.map(
          (v) =>
            `${v.id}: ${v.nodes
              .map((n) => n.target.join(" "))
              .slice(0, 3)
              .join(" | ")}`,
        );
        check(bad.length === 0, `${p.path} axe${bad.length ? ` -> ${bad.join("; ")}` : ""}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(overflow <= 0, `${p.path} no horizontal page overflow (${overflow}px)`);
        // Card-style links must render as one box; an inline link around block content splits (BUG-017).
        const split = await page.evaluate(() =>
          [...document.querySelectorAll("a.card, a.stat, a.btn")]
            .filter((el) => el.getClientRects().length > 1)
            .map((el) => el.textContent.trim().slice(0, 30)),
        );
        check(
          split.length === 0,
          `${p.path} card links render as single boxes${split.length ? ` -> ${split.join("; ")}` : ""}`,
        );
        if (shotsDir) await page.screenshot({ path: join(shotsDir, `${slug(p.path)}-${theme}-${width}.png`) });
      }
      check(errors.length === 0, `no console or page errors${errors.length ? `: ${errors[0]}` : ""}`);
      await ctx.close();
    }
  }

  console.log("\nHeaders");
  const res = await fetch(`${base}/devlog/`);
  const csp = res.headers.get("content-security-policy") ?? "";
  check(
    csp.includes("default-src 'self'") && csp.includes("'sha256-"),
    "pages are served with the Content-Security-Policy",
  );
  check(res.headers.get("x-frame-options") === "DENY", "pages refuse framing");

  console.log("\nBehaviour");
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const page = await ctx.newPage();
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  check((await page.getAttribute("html", "data-theme")) === null, "with no choice saved, the page follows the OS");
  check((await page.getAttribute("#theme-toggle", "aria-pressed")) === "true", "the toggle shows dark on a dark OS");
  await page.click("#theme-toggle");
  check((await page.getAttribute("html", "data-theme")) === "light", "the toggle switches to light");
  await page.reload({ waitUntil: "networkidle" });
  check((await page.getAttribute("html", "data-theme")) === "light", "the choice persists across reloads");
  await page.keyboard.press("/");
  check(await page.locator("#search-dialog").evaluate((d) => d.open), "pressing / opens search");
  check(
    await page.locator("#search-input").evaluate((i) => i === document.activeElement),
    "the search input is focused",
  );
  await page.keyboard.type("ollama");
  await page.waitForSelector("#search-results a");
  check((await page.locator("#search-results a").count()) > 0, "typing shows results");
  await page.keyboard.press("ArrowDown");
  check(
    await page
      .locator("#search-results a")
      .first()
      .evaluate((a) => a === document.activeElement),
    "ArrowDown moves into the results",
  );
  await page.keyboard.press("Escape");
  check(!(await page.locator("#search-dialog").evaluate((d) => d.open)), "Escape closes search");
  await page.click("#search-open");
  await page.keyboard.press("Escape");
  check(
    await page.locator("#search-open").evaluate((b) => b === document.activeElement),
    "focus returns to the Search button",
  );
  await page.goto(`${base}/bugs/`, { waitUntil: "networkidle" });
  const bugForm = page.locator('[data-filter-for="bug-table"]');
  check(await bugForm.isVisible(), "bug filters appear once JavaScript runs");
  const total = await page.locator("#bug-table tbody tr").count();
  const sev = await page.locator("#bug-table tbody tr").first().getAttribute("data-severity");
  await bugForm.locator(`input[name="severity"][value="${sev}"]`).uncheck();
  const shown = await page.locator("#bug-table tbody tr:visible").count();
  check(shown < total, `unchecking ${sev} hides ${sev} rows (${shown} of ${total} shown)`);
  check(
    (await bugForm.locator("[data-filter-count]").textContent()) === `Showing ${shown} of ${total}`,
    "the filter count matches",
  );
  check(await page.locator('[data-filter-for="risk-table"]').isVisible(), "risk filters appear too");
  await page.goto(`${base}/bugs/#bug-001`, { waitUntil: "networkidle" });
  check(await page.locator("#bug-001").isVisible(), "a deep link to a bug shows it");
  await page.goto(`${base}/devlog/`, { waitUntil: "networkidle" });
  check(await page.locator(".now-card").isVisible(), "the devlog index shows where it is now");
  await page.locator(".entry-title a").first().click();
  check(/\/devlog\/entry-\d{3}\/$/.test(page.url()), "an index card opens its entry");
  const feed = await page.request.get(`${base}/devlog/feed.xml`);
  check(
    feed.ok() && (await feed.text()).includes('<feed xmlns="http://www.w3.org/2005/Atom">'),
    "the Atom feed is served",
  );
  await page.goto(`${base}/no-such-page/`, { waitUntil: "networkidle" });
  check((await page.locator("h1").textContent()) === "Page not found", "unknown paths show the 404 page");
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll site audit checks passed.");

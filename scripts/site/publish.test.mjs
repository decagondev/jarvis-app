import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildSite } from "./build.mjs";
import { APPROVAL_FLAG, checkApproval } from "./deploy.mjs";
import { buildHeadersFile, contentSecurityPolicy, headersFor, parseHeaders, sha256Source } from "./headers.mjs";
import { THEME_BOOT } from "./layout.mjs";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ROOT = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

describe("_headers", () => {
  const rules = parseHeaders(buildHeadersFile());
  it("applies the global rule to every path and the cache rules on top", () => {
    const page = headersFor("/devlog/", rules);
    expect(page["Content-Security-Policy"]).toBe(contentSecurityPolicy());
    expect(page["X-Content-Type-Options"]).toBe("nosniff");
    expect(page["X-Frame-Options"]).toBe("DENY");
    expect(page["Cache-Control"]).toContain("must-revalidate");
    expect(headersFor("/assets/site.css", rules)["Cache-Control"]).toBe("public, max-age=3600");
    expect(headersFor("/search-index.json", rules)["Cache-Control"]).toBe("public, max-age=300");
  });
  it("parses comments, blank lines, CRLF and values containing colons", () => {
    expect(parseHeaders("# c\r\n/a/*\r\n  X-One: 1\r\n\r\n/b\r\n  X-Two: two: parts\r\n")).toEqual([
      { pattern: "/a/*", headers: { "X-One": "1" } },
      { pattern: "/b", headers: { "X-Two": "two: parts" } },
    ]);
    expect(headersFor("/b", parseHeaders("/a/*\n  X: 1\n"))).toEqual({});
  });
});

describe("Content-Security-Policy", () => {
  const csp = contentSecurityPolicy();
  it("is locked down: same-origin only, no inline styles, no plugins, framing or form posts", () => {
    for (const d of [
      "default-src 'self'",
      "style-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
      "connect-src 'self'",
    ])
      expect(csp).toContain(d);
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("allows exactly the theme boot script, by hash", () => {
    expect(csp).toContain(sha256Source(THEME_BOOT));
    expect(sha256Source("a")).toBe(`'sha256-${createHash("sha256").update("a").digest("base64")}'`);
  });
});

describe("the built site under that policy", () => {
  let out;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "jarvis-publish-"));
    buildSite({ root: ROOT, outDir: out, date: "2026-12-16" });
  });

  it("writes _headers into the output", () => {
    expect(readFileSync(join(out, "_headers"), "utf8")).toBe(buildHeadersFile());
  });

  it("has no inline script other than the hashed theme boot, and no inline styles", () => {
    for (const f of walk(out).filter((x) => x.endsWith(".html"))) {
      const html = readFileSync(f, "utf8");
      const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
      expect(inline, f).toEqual([THEME_BOOT]);
      expect(html, f).not.toMatch(/\sstyle="|<style[\s>]/);
      expect(html).not.toMatch(/\son[a-z]+="/); // no inline event handlers
      for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:)?\/\/[^"]+"/g))
        throw new Error(`${f}: third-party ${m[0]}`);
    }
  });
});

describe("owner-gated publishing", () => {
  it("refuses without the approval flag and accepts it with", () => {
    expect(checkApproval([])).toMatchObject({ ok: false });
    expect(checkApproval([]).message).toContain(APPROVAL_FLAG);
    expect(checkApproval(["--owner-approved"])).toEqual({ ok: true });
  });

  it("exits before building or deploying when run without approval", () => {
    const res = spawnSync(process.execPath, ["scripts/site/deploy.mjs"], { cwd: ROOT, encoding: "utf8" });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("Not publishing");
    expect(res.stdout).not.toContain("Built");
  });

  it("is wired as pnpm site:deploy and a static-assets Worker named jarvis-site", () => {
    expect(JSON.parse(read("package.json")).scripts["site:deploy"]).toBe("node scripts/site/deploy.mjs");
    const cfg = read("wrangler.site.jsonc");
    expect(cfg).toMatch(/"name":\s*"jarvis-site"/);
    expect(cfg).toMatch(/"directory":\s*"\.\/site-dist"/);
    expect(cfg).toMatch(/"not_found_handling":\s*"404-page"/);
    expect(cfg).not.toMatch(/"main"/);
  });

  it("deploys from CI only when the owner has enabled it, and only after CI passes on main", () => {
    const wf = read(".github/workflows/site.yml");
    expect(wf).toContain("vars.SITE_DEPLOY_ENABLED == 'true'");
    expect(wf).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(wf).toMatch(/workflows: \[CI\][\s\S]*branches: \[main\]/);
    expect(wf).toContain("node scripts/site/deploy.mjs --owner-approved");
    expect(wf).not.toMatch(/pull_request/);
  });

  it("keeps the site address in links.json and links it from the README", () => {
    const { site } = JSON.parse(read("site/data/links.json"));
    expect(site).toMatch(/^https:\/\//);
    expect(read("README.md")).toContain(site);
  });
});

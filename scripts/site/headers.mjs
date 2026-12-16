// Security and cache headers for the published site, in Cloudflare's `_headers` format. The local dev
// server and the audit apply the same rules, so a Content-Security-Policy that breaks a page is caught
// before deploy, not after.
import { createHash } from "node:crypto";
import { THEME_BOOT } from "./layout.mjs";

export const sha256Source = (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

/** No inline styles and one inline script (the theme boot, allowed by hash); everything else same-origin. */
export function contentSecurityPolicy(inlineScripts = [THEME_BOOT]) {
  return [
    "default-src 'self'",
    `script-src 'self' ${inlineScripts.map(sha256Source).join(" ")}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function buildHeadersFile() {
  return `/*
  Content-Security-Policy: ${contentSecurityPolicy()}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Cache-Control: public, max-age=0, must-revalidate

/assets/*
  Cache-Control: public, max-age=3600

/search-index.json
  Cache-Control: public, max-age=300
`;
}

/** Parses `_headers` text into rules: [{ pattern, headers: { name: value } }]. */
export function parseHeaders(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), headers: {} };
      rules.push(current);
    } else if (current) {
      const i = raw.indexOf(":");
      if (i > 0) current.headers[raw.slice(0, i).trim()] = raw.slice(i + 1).trim();
    }
  }
  return rules;
}

const toRegExp = (pattern) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
  );

/** Rules matching the path, later ones overriding earlier ones for the same header. */
export function headersFor(path, rules) {
  const out = {};
  for (const r of rules) if (toRegExp(r.pattern).test(path)) Object.assign(out, r.headers);
  return out;
}

// Maps relative repo links in the docs (`ARCHITECTURE.md#ports`) to site URLs. A doc with no page
// yet renders its links as plain text (null), so the site never has a dead link.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

/** Registry values are a URL string or a function (hash) => URL. */
export function makeLinkResolver(registry = {}) {
  return (href) => {
    const [file, hash] = href.replace(/^(\.\/|\.\.\/docs\/|\.\.\/|docs\/)/, "").split("#");
    const target = registry[file];
    if (!target) return null;
    if (typeof target === "function") return target(hash);
    return hash ? `${target}#${hash}` : target;
  };
}

const page = (path) => (hash) => (hash ? `${path}#${hash}` : path);

export const DEFAULT_LINKS = {
  "PRODUCT_ROADMAP.md": page("/roadmap/"),
  "ARCHITECTURE.md": page("/engineering/"),
  "METHODOLOGY.md": page("/engineering/process/"),
  "DEPLOYMENT.md": page("/engineering/deployment/"),
  "KNOWN_GAPS.md": page("/engineering/known-gaps/"),
};

/** Doc links plus one entry per ADR, found on disk so a new ADR is linked automatically. */
export function buildLinkRegistry(root) {
  const adr = {};
  for (const f of adrFiles(root)) {
    const to = page(`/engineering/decisions/${f.slice(0, 4)}/`);
    adr[`adr/${f}`] = to;
    adr[f] = to; // links between ADRs are written relative to docs/adr/
  }
  return { ...DEFAULT_LINKS, ...adr };
}

export const adrFiles = (root) =>
  readdirSync(resolve(root, "docs/adr"))
    .filter((f) => /^\d{4}-.+\.md$/.test(f))
    .sort();

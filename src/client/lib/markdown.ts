import { Marked, type Tokens } from "marked";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
function safeHref(href: string): string | null {
  try {
    const url = new URL(href, "https://invalid.invalid/");
    if (url.origin === "https://invalid.invalid") return null; // relative links mean nothing in a reply
    return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Markdown for model replies. Model output is untrusted: raw HTML is shown as text, links keep only
 * http(s)/mailto and open in a new tab without referrer, and images become links (no remote loads).
 */
const md = new Marked({ gfm: true, breaks: true, async: false });
md.use({
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(token.text);
    },
    link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      const href = safeHref(token.href);
      if (!href) return text;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
    },
    image(token: Tokens.Image) {
      const href = safeHref(token.href);
      const label = escapeHtml(token.text || "image");
      return href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">[${label}]</a>`
        : `[${label}]`;
    },
  },
});

export function renderMarkdown(source: string): string {
  return md.parse(source) as string;
}

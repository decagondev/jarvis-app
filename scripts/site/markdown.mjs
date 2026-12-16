// Markdown -> HTML for the site. The input is this repository's own docs (trusted), so raw HTML in
// markdown is allowed; everything generated around it is escaped.

import { Marked } from "marked";
import { diagramFile, diagramText } from "./mermaid.mjs";

export const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** GitHub's heading anchor: lowercase, punctuation dropped, spaces to hyphens. Matches links written in the docs. */
export function githubSlug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** Plain text of a fragment of HTML, for the search index and descriptions. */
export function stripHtml(html, tagSeparator = " ") {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, tagSeparator)
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Inline-only markdown (no wrapping paragraph) as HTML. */
export function renderInline(text) {
  return new Marked({ gfm: true }).parseInline(text);
}

export const isExternal = (href) => /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");

/**
 * @param {string} markdown
 * @param {{ resolveLink?: (href: string) => string | null, headingOffset?: number }} [opts]
 *   resolveLink maps a relative repo link (e.g. `ARCHITECTURE.md#x`) to a site URL, or null to render
 *   the link text without a link, so a repo path with no page never becomes a dead link.
 * @returns {{ html: string, headings: { depth: number, text: string, id: string }[] }}
 */
/** A pre-rendered Mermaid diagram (see mermaid.mjs): light and dark images, a caption and the source. */
function diagramFigure(source) {
  const { title, description } = diagramText(source);
  const img = (theme) => {
    const src = `/assets/diagrams/${diagramFile(source, theme)}`;
    return `<a class="diagram-${theme}" href="${src}"><img src="${src}" alt="${escapeHtml(description || title)}" loading="lazy"></a>`;
  };
  const body = source.replace(/^\s*acc(Title|Descr):.*\n?/gm, "");
  return `<figure class="diagram">${img("light")}${img("dark")}<figcaption>${escapeHtml(title)}${description ? `: ${escapeHtml(description)}` : ""}</figcaption><details><summary>Diagram source</summary><pre tabindex="0" role="region" aria-label="${escapeHtml(title)} source"><code class="language-mermaid">${escapeHtml(body)}</code></pre></details></figure>\n`;
}

export function renderMarkdown(markdown, { resolveLink = () => null } = {}) {
  const headings = [];
  const used = new Map();
  let codeN = 0;
  let tableN = 0;
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        let id = githubSlug(stripHtml(inner)) || "section";
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        headings.push({ depth, text: stripHtml(inner), id });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        let target = href;
        if (!isExternal(href) && !href.startsWith("#")) {
          target = resolveLink(href);
          if (target == null) return inner;
        }
        const ext = isExternal(target);
        const t = title ? ` title="${escapeHtml(title)}"` : "";
        return `<a href="${escapeHtml(target)}"${t}${ext ? ' rel="noopener noreferrer"' : ""}>${inner}</a>`;
      },
      code({ text, lang }) {
        if (lang === "mermaid") return diagramFigure(text);
        // Long lines scroll sideways, so the block must be reachable by keyboard.
        const cls = lang ? ` class="language-${escapeHtml(lang.split(/\s/)[0])}"` : "";
        const label = `Code sample ${++codeN}${lang ? ` (${escapeHtml(lang)})` : ""}`;
        return `<pre tabindex="0" role="region" aria-label="${label}"><code${cls}>${escapeHtml(text)}</code></pre>\n`;
      },
      checkbox({ checked }) {
        // Task-list items in docs are static checklists, not form controls.
        return `<span class="check" role="img" aria-label="${checked ? "done" : "to do"}">${checked ? "☑" : "☐"}</span> `;
      },
      image({ href, title, text }) {
        const t = title ? ` title="${escapeHtml(title)}"` : "";
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${t} loading="lazy" decoding="async">`;
      },
      table(token) {
        // Alignment is a class, not a style attribute, so the CSP needs no inline styles.
        const align = (c) => (c.align && c.align !== "left" ? ` class="align-${c.align}"` : "");
        const header = token.header
          .map((c) => `<th scope="col"${align(c)}>${this.parser.parseInline(c.tokens)}</th>`)
          .join("");
        const rows = token.rows
          .map((r) => `<tr>${r.map((c) => `<td${align(c)}>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`)
          .join("\n");
        return `<div class="table-wrap" tabindex="0" role="region" aria-label="Table ${++tableN}"><table><thead><tr>${header}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
      },
    },
  });
  return { html: marked.parse(markdown), headings };
}

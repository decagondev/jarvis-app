import { Marked, type Token, type Tokens, type TokensList } from "marked";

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

// Footnote numbers for the reply being rendered. Rendering is synchronous, so a module-level list is safe.
let footnoteIds: string[] = [];

/**
 * Markdown for model replies. Model output is untrusted: raw HTML is shown as text, links keep only
 * http(s)/mailto and open in a new tab without referrer, and images become links (no remote loads).
 */
const md = new Marked({ gfm: true, breaks: true, async: false });
/** A maths placeholder: the TeX shown as text until KaTeX (loaded on demand) draws it. Never spoken. */
function mathHtml(tex: string, display: boolean): string {
  const attrs = `class="math${display ? " math-display" : ""}" data-tex="${escapeHtml(tex)}" data-no-speak=""`;
  // Display maths can be wider than a phone, so it scrolls in a box keyboard users can focus.
  return display ? `<div ${attrs} tabindex="0">${escapeHtml(tex)}</div>` : `<span ${attrs}>${escapeHtml(tex)}</span>`;
}

type MathToken = { type: "mathBlock" | "mathInline"; raw: string; tex: string; display: boolean };

// Inline maths (S39): `$...$` (no space just inside, no digit straight after, so "$5 and $10" stays text),
// `\(...\)`, and display maths written inline, `$$...$$` or `\[...\]`.
const INLINE_MATH = [
  { re: /^\$\$([^$]+?)\$\$/, display: true },
  { re: /^\\\[([\s\S]+?)\\\]/, display: true },
  { re: /^\\\(([\s\S]+?)\\\)/, display: false },
  { re: /^\$(?![\s$])((?:\\\$|[^$\n])+?)(?<![\s\\])\$(?!\d)/, display: false },
];

/** GitHub-style alerts (S39): `> [!NOTE]` and friends, with a text label (never colour alone). */
const CALLOUTS: Record<string, { label: string; icon: string }> = {
  note: { label: "Note", icon: "i" },
  tip: { label: "Tip", icon: "✓" },
  important: { label: "Important", icon: "!" },
  warning: { label: "Warning", icon: "!" },
  caution: { label: "Caution", icon: "×" },
};

md.use({
  extensions: [
    {
      name: "mathBlock",
      level: "block",
      start: (src: string) => src.match(/^ {0,3}(\$\$|\\\[)/m)?.index,
      tokenizer(src: string): MathToken | undefined {
        const m = /^ {0,3}(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/.exec(src);
        if (!m) return undefined;
        return { type: "mathBlock", raw: m[0], tex: (m[1] ?? m[2]).trim(), display: true };
      },
      renderer: (token) => `${mathHtml((token as unknown as MathToken).tex, true)}\n`,
    },
    {
      name: "mathInline",
      level: "inline",
      start: (src: string) => src.match(/\$|\\[([]/)?.index,
      tokenizer(src: string): MathToken | undefined {
        for (const { re, display } of INLINE_MATH) {
          const m = re.exec(src);
          if (m) return { type: "mathInline", raw: m[0], tex: m[1].trim(), display };
        }
        return undefined;
      },
      renderer: (token) => mathHtml((token as unknown as MathToken).tex, (token as unknown as MathToken).display),
    },
    {
      // A footnote reference, `[^id]`, shown as its number. Plain text (no anchors), so ids never clash
      // between replies on the same page.
      name: "footnoteRef",
      level: "inline",
      start: (src: string) => src.indexOf("[^"),
      tokenizer(src: string) {
        const m = /^\[\^([^\]\s]+)\]/.exec(src);
        if (!m || !footnoteIds.includes(m[1])) return undefined;
        return { type: "footnoteRef", raw: m[0], id: m[1] };
      },
      renderer(token) {
        const n = footnoteIds.indexOf((token as unknown as { id: string }).id) + 1;
        return `<sup class="fn-ref">[${n}]</sup>`;
      },
    },
  ],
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
    blockquote(this: { parser: { parse(t: Token[]): string } }, token: Tokens.Blockquote) {
      const body = this.parser.parse(token.tokens);
      const m = /^<p>\[!(note|tip|important|warning|caution)\][ \t]*(?:<br>\n?|\n)?/i.exec(body);
      if (!m) return `<blockquote>\n${body}</blockquote>\n`;
      const kind = m[1].toLowerCase();
      const { label, icon } = CALLOUTS[kind];
      const rest = `<p>${body.slice(m[0].length)}`.replace(/^<p><\/p>\n?/, "");
      return `<div class="callout callout-${kind}" role="note" aria-label="${label}"><p class="callout-title"><span class="callout-icon" aria-hidden="true">${icon}</span>${label}</p>${rest}</div>\n`;
    },
    // Task list boxes are read-only and labelled, so screen readers say whether each item is done.
    checkbox({ checked }: Tokens.Checkbox) {
      return `<input type="checkbox" disabled${checked ? " checked" : ""} aria-label="${checked ? "Done" : "Not done"}"> `;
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

/** One top-level piece of a reply: sanitised HTML, or a code block that the page draws itself. */
export type Block =
  | { kind: "html"; key: string; html: string }
  | { kind: "code"; key: string; lang: string; text: string; closed: boolean };

type Footnote = { id: string; text: string };

/** Takes `[^id]: text` definitions out of the reply, so they can be listed at its end. */
export function splitFootnotes(source: string): { body: string; notes: Footnote[] } {
  const notes: Footnote[] = [];
  const body = source.replace(/^\[\^([^\]\s]+)\]:[ \t]*(.*)$/gm, (_all, id: string, text: string) => {
    if (!notes.some((n) => n.id === id)) notes.push({ id, text });
    return "";
  });
  return { body: notes.length ? body.replace(/\n{3,}/g, "\n\n") : source, notes };
}

const FENCE_CLOSED = /\n {0,3}(`{3,}|~{3,})[ \t]*$/;

function codeBlock(token: Tokens.Code, key: string): Block {
  const indented = token.codeBlockStyle === "indented";
  return {
    kind: "code",
    key,
    lang: (token.lang ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "",
    text: token.text,
    closed: indented || FENCE_CLOSED.test(token.raw.trimEnd()),
  };
}

function blockHtml(token: Token, links: TokensList["links"]): string {
  const list = Object.assign([token], { links }) as unknown as TokensList;
  const html = md.parser(list);
  // Wide tables scroll inside a focusable region, so keyboard users can scroll them too.
  if (token.type !== "table") return html;
  // Named by its columns, so several tables in one reply are told apart.
  const columns = (token as Tokens.Table).header.map((h) => h.text.replace(/[*_`~[\]]/g, "").trim()).filter(Boolean);
  const name = columns.length ? `Table: ${columns.join(", ")}`.slice(0, 80) : "Table";
  return `<div class="table-wrap" role="region" aria-label="${escapeHtml(name)}" tabindex="0">${html}</div>`;
}

/** Renders one block's HTML, remembering it by its source so unchanged blocks are never rendered twice. */
export type BlockCache = Map<string, string>;

/**
 * Splits a reply into blocks. While a reply streams, only its last block or two change, so with a shared
 * `cache` each update renders just those (`onRender` counts renders, for tests).
 */
export function toBlocks(source: string, cache: BlockCache = new Map(), onRender?: () => void): Block[] {
  const { body, notes } = splitFootnotes(source.replace(/\r\n?/g, "\n"));
  footnoteIds = notes.map((n) => n.id);
  const notesKey = footnoteIds.join("\u0000");
  try {
    const tokens = md.lexer(body);
    const blocks: Block[] = [];
    const used = new Set<string>();
    tokens.forEach((token, i) => {
      if (token.type === "space") return;
      const key = String(i);
      if (token.type === "code") {
        blocks.push(codeBlock(token as Tokens.Code, key));
        return;
      }
      const cacheKey = `${notesKey}\u0001${token.raw}`;
      used.add(cacheKey);
      let html = cache.get(cacheKey);
      if (html === undefined) {
        html = blockHtml(token, tokens.links);
        onRender?.();
        cache.set(cacheKey, html);
      }
      blocks.push({ kind: "html", key, html });
    });
    // Forget blocks that are gone (earlier partial versions of the block still streaming).
    for (const k of cache.keys()) if (!used.has(k)) cache.delete(k);
    if (notes.length) {
      const items = notes.map((n) => `<li>${md.parseInline(n.text) as string}</li>`).join("");
      blocks.push({
        kind: "html",
        key: "footnotes",
        html: `<section class="footnotes" aria-label="Footnotes"><ol>${items}</ol></section>`,
      });
    }
    return blocks;
  } finally {
    footnoteIds = [];
  }
}

/**
 * While a reply streams, a table's header row arrives a line before the row that makes it a table, so it
 * would flash up as a paragraph first. A trailing lone `|` line is held back until the next line arrives.
 */
export function holdBackPartial(source: string): string {
  const m = /(^|\n\n)(\|[^\n]*)$/.exec(source);
  return m ? source.slice(0, source.length - m[2].length) : source;
}

/** The whole reply as one HTML string (code blocks drawn plainly). Used where no interactive view is needed. */
export function renderMarkdown(source: string): string {
  return toBlocks(source)
    .map((b) =>
      b.kind === "html"
        ? b.html
        : `<pre><code${b.lang ? ` class="language-${escapeHtml(b.lang)}"` : ""}>${escapeHtml(b.text)}\n</code></pre>\n`,
    )
    .join("");
}

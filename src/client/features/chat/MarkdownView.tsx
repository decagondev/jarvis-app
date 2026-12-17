import { Fragment, forwardRef, memo, useEffect, useMemo, useRef, useState } from "react";
import { languageLabel } from "../../lib/code-languages";
import type { CodeToken } from "../../lib/highlight";
import { type Block, type BlockCache, holdBackPartial, toBlocks } from "../../lib/markdown";

/** One block of sanitised HTML. Memoised, so a streaming reply re-renders only the blocks that changed. */
const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: output of the sanitising Markdown renderer
  return <div className="md-block" dangerouslySetInnerHTML={{ __html: html }} />;
});

/** Blocks longer than this get line numbers and a wrap toggle. */
export const LONG_BLOCK = 10;

/**
 * Coloured tokens for a finished block, or null while plain. The highlighter is imported only when a
 * closed block needs it (S37), so it never weighs on the first page load; failures leave the block plain.
 */
function useHighlight(text: string, lang: string, closed: boolean): CodeToken[][] | null {
  const [tokens, setTokens] = useState<CodeToken[][] | null>(null);
  useEffect(() => {
    if (!closed || !lang) return;
    let live = true;
    import("../../lib/highlight")
      .then((m) => m.highlightCode(text, lang))
      .then((t) => live && setTokens(t))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [text, lang, closed]);
  return tokens;
}

const plainLines = (text: string): CodeToken[][] => text.split("\n").map((content) => [{ content }]);

/**
 * A code block with its language, a Copy button and, once its fence closes, syntax highlighting. Long
 * blocks get line numbers (CSS counters, so they're never copied or spoken) and a wrap toggle. The header is
 * never spoken or highlighted.
 */
export const CodeBlock = memo(function CodeBlock({
  lang,
  text,
  closed = true,
}: {
  lang: string;
  text: string;
  closed?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const label = languageLabel(lang);
  const tokens = useHighlight(text, lang, closed);
  const lines = tokens ?? plainLines(text);
  const long = lines.length > LONG_BLOCK;
  return (
    <div className="code-block" data-highlighted={tokens ? "" : undefined}>
      <div className="code-head" data-no-speak="">
        <span className="code-lang">{label}</span>
        <span className="code-actions">
          {long && (
            <button type="button" className="code-copy" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
              Wrap
            </button>
          )}
          <button
            type="button"
            className="code-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? (
              "Copied"
            ) : (
              <>
                {"Copy "}
                <span className="sr-only">{label === "Code" ? "code" : `${label} code`}</span>
              </>
            )}
          </button>
        </span>
        <span className="sr-only" aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </div>
      {/* Focusable, so keyboard users can scroll a wide block sideways. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <pre tabIndex={0} className={[long && "numbered", wrap && "wrap"].filter(Boolean).join(" ") || undefined}>
        <code className={lang ? `language-${lang}` : undefined}>
          {lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and re-rendered as a whole
            <Fragment key={i}>
              {i > 0 && "\n"}
              <span className="code-line">
                {line.map((t, j) =>
                  t.color || t.italic || t.bold ? (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positional within their line
                      key={j}
                      style={{
                        color: t.color,
                        fontStyle: t.italic ? "italic" : undefined,
                        fontWeight: t.bold ? 600 : undefined,
                      }}
                    >
                      {t.content}
                    </span>
                  ) : (
                    t.content
                  ),
                )}
              </span>
            </Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
});

function BlockView({ block }: { block: Block }) {
  return block.kind === "html" ? (
    <HtmlBlock html={block.html} />
  ) : (
    <CodeBlock lang={block.lang} text={block.text} closed={block.closed} />
  );
}

/** A reply's Markdown, drawn block by block. Raw HTML is escaped and only safe links survive (lib/markdown). */
export const MarkdownView = forwardRef<HTMLDivElement, { source: string; streaming?: boolean; speaking?: boolean }>(
  function MarkdownView({ source, streaming = false, speaking = false }, ref) {
    const cache = useRef<BlockCache>(new Map());
    const blocks = useMemo(
      () => toBlocks(streaming ? holdBackPartial(source) : source, cache.current),
      [source, streaming],
    );
    return (
      <div ref={ref} className="md" data-speaking={speaking || undefined}>
        {blocks.map((b) => (
          <BlockView key={b.key} block={b} />
        ))}
      </div>
    );
  },
);

import { Fragment, memo, useEffect, useState } from "react";
import { languageLabel } from "../../../shared/markdown/code-languages";
import type { CodeToken } from "../../lib/highlight";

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

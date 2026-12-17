import { forwardRef, memo, useMemo, useRef, useState } from "react";
import { languageLabel } from "../../lib/code-languages";
import { type Block, type BlockCache, holdBackPartial, toBlocks } from "../../lib/markdown";

/** One block of sanitised HTML. Memoised, so a streaming reply re-renders only the blocks that changed. */
const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: output of the sanitising Markdown renderer
  return <div className="md-block" dangerouslySetInnerHTML={{ __html: html }} />;
});

/** A code block with its language and a Copy button. The header is never spoken or highlighted. */
export const CodeBlock = memo(function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const label = languageLabel(lang);
  return (
    <div className="code-block">
      <div className="code-head" data-no-speak="">
        <span className="code-lang">{label}</span>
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
        <span className="sr-only" aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </div>
      {/* Focusable, so keyboard users can scroll a wide block sideways. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <pre tabIndex={0}>
        <code className={lang ? `language-${lang}` : undefined}>{text}</code>
      </pre>
    </div>
  );
});

function BlockView({ block }: { block: Block }) {
  return block.kind === "html" ? <HtmlBlock html={block.html} /> : <CodeBlock lang={block.lang} text={block.text} />;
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

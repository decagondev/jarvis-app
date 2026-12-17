import { forwardRef, memo, useMemo, useRef } from "react";
import { type Block, type BlockCache, holdBackPartial, toBlocks } from "../../lib/markdown";
import { CodeBlock } from "./CodeBlock";
import { DiagramBlock } from "./DiagramBlock";

/** One block of sanitised HTML. Memoised, so a streaming reply re-renders only the blocks that changed. */
const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: output of the sanitising Markdown renderer
  return <div className="md-block" dangerouslySetInnerHTML={{ __html: html }} />;
});

function BlockView({ block }: { block: Block }) {
  if (block.kind === "html") return <HtmlBlock html={block.html} />;
  if (block.lang === "mermaid") return <DiagramBlock source={block.text} closed={block.closed} />;
  return <CodeBlock lang={block.lang} text={block.text} closed={block.closed} />;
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

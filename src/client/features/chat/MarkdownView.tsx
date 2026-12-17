import { forwardRef, memo, useEffect, useMemo, useRef } from "react";
import { type Block, type BlockCache, holdBackPartial, toBlocks } from "../../lib/markdown";
import { CodeBlock } from "./CodeBlock";
import { DiagramBlock } from "./DiagramBlock";

/**
 * One block of sanitised HTML. Memoised, so a streaming reply re-renders only the blocks that changed. Maths
 * placeholders in it are drawn by KaTeX, imported only when a block has maths (S39).
 */
const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!html.includes("data-tex=")) return;
    let live = true;
    import("../../lib/math").then((m) => live && ref.current && m.renderMath(ref.current)).catch(() => {}); // without KaTeX the TeX source stays readable
    return () => {
      live = false;
    };
  }, [html]);
  // biome-ignore lint/security/noDangerouslySetInnerHtml: output of the sanitising Markdown renderer
  return <div ref={ref} className="md-block" dangerouslySetInnerHTML={{ __html: html }} />;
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

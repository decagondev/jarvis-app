import { useEffect, useMemo, useState } from "react";
import { diagramLabel } from "../../../shared/markdown/diagram-label";
import { useColorScheme } from "../../lib/color-scheme";
import { CodeBlock } from "./CodeBlock";

type Drawn = { svg: string } | { error: string } | null;

/** Draws a finished diagram with the lazily loaded renderer, again whenever the theme changes. */
function useDiagram(source: string, closed: boolean): Drawn {
  const scheme = useColorScheme();
  const [drawn, setDrawn] = useState<Drawn>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scheme is the trigger; the renderer reads the theme's colours itself
  useEffect(() => {
    if (!closed) return;
    let live = true;
    import("../../lib/diagram")
      .then((m) => m.renderDiagram(source))
      .then((d) => live && setDrawn(d))
      .catch(() => live && setDrawn({ error: "unavailable" }));
    return () => {
      live = false;
    };
  }, [source, closed, scheme]);
  return drawn;
}

/**
 * A Mermaid block (S38). While it streams, or until it's drawn, it shows as code. Once drawn it's an SVG with
 * a text alternative, a Source toggle, Copy source and Download SVG. Invalid Mermaid shows its source with a
 * short note, and the rest of the reply is unaffected.
 */
export function DiagramBlock({ source, closed }: { source: string; closed: boolean }) {
  const drawn = useDiagram(source, closed);
  const label = useMemo(() => diagramLabel(source), [source]);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!closed || !drawn) return <CodeBlock lang="mermaid" text={source} closed={false} />;
  if ("error" in drawn)
    return (
      <div className="diagram-failed">
        <p className="diagram-note">Couldn't draw this diagram, so here's its source.</p>
        <CodeBlock lang="mermaid" text={source} />
      </div>
    );

  const download = () => {
    const url = URL.createObjectURL(new Blob([drawn.svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "diagram.svg";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <div className="code-block diagram-block">
      <div className="code-head" data-no-speak="">
        <span className="code-lang">Diagram</span>
        <span className="code-actions">
          <button
            type="button"
            className="code-copy"
            aria-pressed={showSource}
            onClick={() => setShowSource((s) => !s)}
          >
            Source
          </button>
          <button
            type="button"
            className="code-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(source).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? "Copied" : "Copy source"}
          </button>
          <button type="button" className="code-copy" onClick={download}>
            Download SVG
          </button>
        </span>
        <span className="sr-only" aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </div>
      {showSource ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        <pre tabIndex={0}>
          <code className="language-mermaid">{source}</code>
        </pre>
      ) : (
        // The labelled picture is also the scroll box, so a wide diagram scrolls sideways and keyboard users
        // can focus it. Its SVG is presentational: the label says what it shows.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        <div className="diagram-scroll" role="img" aria-label={label} tabIndex={0} data-no-speak="">
          <div
            className="diagram"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid's strict output, sanitised again by sanitizeSvg
            dangerouslySetInnerHTML={{ __html: drawn.svg }}
          />
        </div>
      )}
    </div>
  );
}

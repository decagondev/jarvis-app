// Mermaid diagrams in replies (S38). Imported on demand, only when a reply has a finished diagram. The
// source is untrusted model output: Mermaid runs at its strict security level with HTML labels off, and the
// SVG it returns is sanitised again before the page shows it.
import DOMPurify from "dompurify";
import mermaid from "mermaid";

/**
 * Keeps only SVG drawing, a second line of defence behind Mermaid's own strict mode. DOMPurify's SVG
 * profiles already drop scripts, HTML (foreignObject) and event handlers; dropping every `href` as well
 * stops links out of the picture and remote loads (`<image>`, `<feImage>`, `<use>`), which the profiles allow.
 */
export function sanitizeSvg(svg: string): string {
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_ATTR: ["href", "xlink:href"],
  });
}

/** Mermaid's theme from the app's live design tokens, so a diagram matches light or dark. */
function themeVariables(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(`--jv-${name}`).trim();
  return {
    darkMode: String(document.documentElement.getAttribute("data-theme") === "dark"),
    background: token("surface-2"),
    fontFamily: token("font-sans") || "system-ui, sans-serif",
    primaryColor: token("surface"),
    primaryTextColor: token("text"),
    primaryBorderColor: token("accent"),
    secondaryColor: token("accent-soft"),
    tertiaryColor: token("surface-2"),
    lineColor: token("text-muted"),
    textColor: token("text"),
    mainBkg: token("surface"),
    nodeBorder: token("accent"),
    noteBkgColor: token("accent-soft"),
    noteTextColor: token("text"),
    titleColor: token("text"),
    edgeLabelBackground: token("surface-2"),
    // Pie slices: distinct, strong theme colours, each with the theme's contrast colour for its label.
    pie1: token("accent"),
    pie2: token("code-function"),
    pie3: token("code-string"),
    pie4: token("code-parameter"),
    pie5: token("code-keyword"),
    pie6: token("code-constant"),
    pieSectionTextColor: token("accent-contrast"),
    pieStrokeColor: token("surface"),
    pieOuterStrokeColor: token("border"),
    pieTitleTextColor: token("text"),
    pieLegendTextColor: token("text"),
  };
}

let count = 0;

/** Draws a diagram. Resolves to sanitised SVG, or to an error when the source isn't valid Mermaid. */
export async function renderDiagram(source: string): Promise<{ svg: string } | { error: string }> {
  const natural = { useMaxWidth: false };
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables: themeVariables(),
    htmlLabels: false,
    flowchart: { ...natural, htmlLabels: false },
    sequence: natural,
    class: natural,
    state: natural,
    er: natural,
    // Gantt charts otherwise size themselves to their (off-screen) container and squash their axis.
    gantt: { ...natural, useWidth: 720 },
    pie: natural,
    journey: natural,
  });
  try {
    await mermaid.parse(source);
    const { svg } = await mermaid.render(`jv-diagram-${++count}`, source);
    const clean = sanitizeSvg(svg);
    return clean.includes("<svg") ? { svg: clean } : { error: "empty" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "invalid" };
  }
}

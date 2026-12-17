// A Mermaid diagram's kind from its first line (S38, S41). Apart from the full text alternative, so speech can
// name a diagram without loading the label logic with the page.

const KINDS: [RegExp, string][] = [
  [/^(graph|flowchart)\b/, "Flowchart"],
  [/^sequenceDiagram\b/, "Sequence diagram"],
  [/^classDiagram\b/, "Class diagram"],
  [/^stateDiagram(-v2)?\b/, "State diagram"],
  [/^erDiagram\b/, "Entity relationship diagram"],
  [/^gantt\b/, "Gantt chart"],
  [/^pie\b/, "Pie chart"],
  [/^journey\b/, "User journey"],
  [/^mindmap\b/, "Mind map"],
  [/^timeline\b/, "Timeline"],
  [/^gitGraph\b/, "Git graph"],
];

/** "Flowchart", "Pie chart" and so on, from a diagram's first line or whole source; "Diagram" if unknown. */
export function diagramKind(source: string): string {
  const head =
    source
      .replace(/^---\n[\s\S]*?\n---\n?/, "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("%%")) ?? "";
  return KINDS.find(([re]) => re.test(head))?.[1] ?? "Diagram";
}

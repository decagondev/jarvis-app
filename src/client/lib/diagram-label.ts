// A text alternative for a Mermaid diagram (S38): its kind and title, or its first few labels.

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

const clean = (s: string) =>
  s
    .replace(/^["'`]|["'`]$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

/** "Flowchart: Sign-in flow", "Sequence diagram with Browser, Worker, D1", or just "Diagram". */
export function diagramLabel(source: string): string {
  let text = source.replace(/\r\n?/g, "\n").trim();
  let title: string | undefined;
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (front) {
    title = /^title:\s*(.+)$/m.exec(front[1])?.[1];
    text = text.slice(front[0].length);
  }
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));
  const head = lines[0] ?? "";
  const kind = KINDS.find(([re]) => re.test(head))?.[1] ?? "Diagram";
  title ??= /^pie\s+(?:showData\s+)?title\s+(.+)$/.exec(head)?.[1];
  title ??= lines.map((l) => /^(?:title|accTitle:?)\s+(.+)$/.exec(l)?.[1]).find(Boolean);
  if (title && clean(title)) return `${kind}: ${clean(title)}`;
  const labels: string[] = [];
  for (const line of lines.slice(1)) {
    const found = [
      ...line.matchAll(/\[\(?([^\]()]+)\)?\]|\(\(?([^()]+)\)?\)|\{\{?([^{}]+)\}?\}/g),
      ...line.matchAll(/^(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/g),
    ].map((m) => clean(m.slice(1).filter(Boolean).at(-1) ?? ""));
    for (const label of found) if (/[\p{L}\p{N}]/u.test(label) && !labels.includes(label)) labels.push(label);
    if (labels.length >= 3) break;
  }
  return labels.length ? `${kind} with ${labels.slice(0, 3).join(", ")}` : kind;
}

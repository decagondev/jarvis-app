import { describe, expect, it } from "vitest";
import { diagramLabel } from "./diagram-label";

describe("diagramLabel (S38)", () => {
  it.each([
    ["graph TD\n  A[Start] --> B{Ready?}\n  B -->|yes| C(Go)", "Flowchart with Start, Ready?, Go"],
    ["flowchart LR\n  a --> b", "Flowchart"],
    [
      "sequenceDiagram\n  participant Browser\n  participant W as Worker\n  Browser->>W: hi",
      "Sequence diagram with Browser, Worker",
    ],
    ["classDiagram\n  class Animal", "Class diagram"],
    ["stateDiagram-v2\n  [*] --> Idle", "State diagram"],
    ["erDiagram\n  USER ||--o{ ORDER : places", "Entity relationship diagram"],
    ["gantt\n  title Release plan\n  section A\n  Task :a1, 2026-01-01, 3d", "Gantt chart: Release plan"],
    ['pie title Languages\n  "TS" : 60\n  "Py" : 40', "Pie chart: Languages"],
    ["---\ntitle: Sign-in flow\n---\nflowchart TD\n  A --> B", "Flowchart: Sign-in flow"],
    ["%% a comment\ngraph TD\n  A[One]", "Flowchart with One"],
    ["notADiagram", "Diagram"],
    ["", "Diagram"],
  ])("labels %j as %s", (source, label) => {
    expect(diagramLabel(source)).toBe(label);
  });

  it("keeps labels short and stops after three", () => {
    const long = `graph TD\n  A[${"x".repeat(80)}] --> B[two] --> C[three] --> D[four]`;
    const label = diagramLabel(long);
    expect(label).toBe(`Flowchart with ${"x".repeat(40)}, two, three`);
  });
});

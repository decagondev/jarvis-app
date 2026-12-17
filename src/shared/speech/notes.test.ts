import { describe, expect, it } from "vitest";
import { codeBlock, diagramBlock, Notes, spell, tableBlock } from "./notes";

describe("spoken notes (S41)", () => {
  it("announces code by its language", () => {
    const notes = new Notes();
    expect(notes.say([codeBlock("python")])).toEqual(["I've put the Python on screen."]);
    expect(notes.say([codeBlock("sql")])).toEqual(["The SQL's on screen."]);
    expect(notes.say([codeBlock("")])).toEqual(["You'll find the code on screen."]);
    expect(notes.say([codeBlock("bash")])).toEqual(["I've put the command on screen."]);
    expect(notes.say([codeBlock("nonsense-lang")])).toEqual(["The code's on screen."]);
  });

  it("never says the same phrase twice in a row", () => {
    const notes = new Notes();
    const said = Array.from({ length: 9 }, () => notes.say([codeBlock("ts")])[0]);
    for (let i = 1; i < said.length; i++) expect(said[i]).not.toBe(said[i - 1]);
    expect(new Set(said).size).toBe(3);
  });

  it("merges neighbouring code blocks into one note", () => {
    const notes = new Notes();
    expect(notes.say([codeBlock("ts"), codeBlock("ts"), codeBlock("ts")])).toEqual([
      "I've put three TypeScript snippets on screen.",
    ]);
    expect(notes.say([codeBlock("ts"), codeBlock("bash")])).toEqual(["Two snippets are on screen."]);
  });

  it("names a diagram by its kind", () => {
    const notes = new Notes();
    expect(notes.say([diagramBlock("flowchart TD\n  A --> B")])).toEqual(["There's a flowchart on screen."]);
    expect(notes.say([diagramBlock("erDiagram\n  A ||--o{ B : has")])).toEqual([
      "I've drawn an entity relationship diagram on screen.",
    ]);
    expect(notes.say([diagramBlock("nonsense")])).toEqual(["There's a diagram on screen."]);
  });

  it("describes a table from its header row and row count", () => {
    const table =
      "| Planet | Size (km) | **Day Length** | Moons |\n|---|---|---|---|\n| Mercury | 4879 | 59 days | 0 |\n| Venus | 12104 | 243 days | 0 |\n| Mars | 6779 | 24.6 h | 2 |";
    const notes = new Notes();
    expect(notes.say([tableBlock(table)])).toEqual([
      "There's a table on screen with three rows comparing size, day length and moons.",
    ]);
    const wide = "| | A | B | C | D | E |\n|-|-|-|-|-|-|\n| x | 1 | 2 | 3 | 4 | 5 |";
    expect(notes.say([tableBlock(wide)])).toEqual([
      "I've put a table on screen with one row comparing A, B and three more columns.",
    ]);
    expect(notes.say([tableBlock("| Name |\n|---|\n| Ada |\n| Bob |")])).toEqual([
      "There's a table on screen with two rows.",
    ]);
  });

  it("notes formulas, merging neighbours", () => {
    const notes = new Notes();
    expect(notes.say([{ kind: "maths" }])).toEqual(["There's a formula on screen."]);
    expect(notes.say([{ kind: "maths" }, { kind: "maths" }])).toEqual(["There are two formulas on screen."]);
  });

  it("gives mixed neighbours a note each", () => {
    expect(new Notes().say([codeBlock("py"), diagramBlock('pie\n  "A": 1')])).toEqual([
      "I've put the Python on screen.",
      "I've drawn a pie chart on screen.",
    ]);
  });

  it("spells small numbers and leaves large ones as digits", () => {
    expect([spell(1), spell(3), spell(12), spell(13)]).toEqual(["one", "three", "twelve", "13"]);
  });
});

describe("spoken notes in a mixed run (S41)", () => {
  it("merges each run of code inside a mix of blocks", () => {
    expect(
      new Notes().say([codeBlock("py"), codeBlock("py"), tableBlock("| A | B |\n|-|-|\n| 1 | 2 |"), codeBlock("go")]),
    ).toEqual([
      "I've put two Python snippets on screen.",
      "I've put a table on screen with one row comparing B.",
      "You'll find the Go on screen.",
    ]);
  });
});

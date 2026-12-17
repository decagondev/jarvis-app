import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { END, indexEntry, mergeDemos, replaceTour, START, TOUR, tourMarkdown } from "./tour.mjs";

describe("README tour (S29)", () => {
  const index = TOUR.map(indexEntry);

  it("indexes each stop with its theme and width", () => {
    expect(indexEntry({ shot: "shell-dark-360", title: "t", caption: "c" })).toEqual({
      file: "shell-dark-360.png",
      title: "t",
      caption: "c",
      theme: "dark",
      width: 360,
    });
    expect(new Set(index.map((e) => e.file)).size).toBe(index.length);
  });

  it("renders a section between markers, with alt text for every image", () => {
    const md = tourMarkdown(index);
    expect(md.startsWith(START) && md.endsWith(END)).toBe(true);
    expect(md.match(/<img /g)).toHaveLength(index.length);
    expect(md).not.toMatch(/alt=""/);
    expect(tourMarkdown([{ ...index[0], caption: 'say "hi"' }])).toContain("say &quot;hi&quot;");
  });

  it("replaces only the tour section, or appends one", () => {
    const readme = `# Jarvis\n\n${START}\nold\n${END}\n\n## After\n`;
    const next = replaceTour(readme, `${START}\nnew\n${END}`);
    expect(next).toBe(`# Jarvis\n\n${START}\nnew\n${END}\n\n## After\n`);
    expect(replaceTour("# Jarvis\n", "S")).toBe("# Jarvis\n\n## Tour\n\nS\n");
  });

  it("keeps the committed index and README in step with the tour", () => {
    const committed = JSON.parse(readFileSync("docs/screenshots/index.json", "utf8"));
    expect(committed).toEqual(index);
    expect(readFileSync("README.md", "utf8")).toContain(tourMarkdown(index));
  });
});

describe("demo index (S47)", () => {
  it("replaces re-recorded clips in place, keeps skipped ones and adds new ones at the end", () => {
    const previous = [
      { file: "barge-in.webm", seconds: 13 },
      { file: "wake-word.webm", seconds: 8 },
    ];
    const fresh = [
      { file: "spoken-code.webm", seconds: 9 },
      { file: "wake-word.webm", seconds: 7 },
    ];
    expect(mergeDemos(previous, fresh)).toEqual([
      { file: "barge-in.webm", seconds: 13 },
      { file: "wake-word.webm", seconds: 7 },
      { file: "spoken-code.webm", seconds: 9 },
    ]);
    expect(mergeDemos([], fresh)).toEqual(fresh);
  });
});

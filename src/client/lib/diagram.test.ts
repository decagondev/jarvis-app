// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), parse: vi.fn(), render: vi.fn() } }));

const { sanitizeSvg, renderDiagram } = await import("./diagram");
const mermaid = (await import("mermaid")).default as unknown as {
  initialize: ReturnType<typeof vi.fn>;
  parse: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
};

const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;

describe("sanitizeSvg (S38)", () => {
  it("keeps the drawing: shapes, text, styles and markers", () => {
    const out = sanitizeSvg(
      svg(
        '<style>.n{fill:red}</style><defs><marker id="m"><path d="M0 0"/></marker></defs><g class="n"><rect width="5" height="5"/><text x="1">Start</text><path d="M1 1L2 2" marker-end="url(#m)"/></g>',
      ),
    );
    for (const kept of ["<rect", "<text", "Start", "<style>", "<marker", "marker-end"]) expect(out).toContain(kept);
  });

  it.each([
    ["a script", "<script>alert(1)</script>", "<script"],
    ["an event handler", '<rect onload="alert(1)" onclick="alert(2)"/>', "onload"],
    ["HTML in a label", '<foreignObject><div><img src=x onerror="alert(1)">Hi</div></foreignObject>', "foreignobject"],
    ["a javascript: link", '<a href="javascript:alert(1)"><text>x</text></a>', "javascript:"],
    ["an xlink link", '<a xlink:href="https://evil.example"><text>x</text></a>', "evil.example"],
    ["an external image", '<image href="https://tracker.example/p.png"/>', "tracker.example"],
    ["a use pointing outside", '<use href="https://evil.example/x.svg#a"/>', "evil.example"],
    [
      "a filter image loading a tracker",
      '<filter id="f"><feImage href="https://tracker.example/f.png"/></filter>',
      "tracker.example",
    ],
    ["a link out of the picture", '<a href="https://evil.example/"><text>x</text></a>', "evil.example"],
  ])("removes %s", (_what, inner, forbidden) => {
    expect(sanitizeSvg(svg(inner)).toLowerCase()).not.toContain(forbidden);
  });
});

describe("renderDiagram (S38)", () => {
  it("runs Mermaid at its strict level with HTML labels off, and sanitises what it returns", async () => {
    mermaid.parse.mockResolvedValue(true);
    mermaid.render.mockResolvedValue({ svg: svg("<text>ok</text><script>alert(1)</script>") });
    const out = await renderDiagram("graph TD; A-->B");
    expect(out).toEqual({ svg: expect.stringContaining("ok") });
    expect("svg" in out && out.svg).not.toContain("<script");
    const config = mermaid.initialize.mock.calls.at(-1)?.[0];
    expect(config).toMatchObject({ startOnLoad: false, securityLevel: "strict", htmlLabels: false });
    expect(config.flowchart.htmlLabels).toBe(false);
  });

  it("reports invalid Mermaid as an error instead of throwing", async () => {
    mermaid.parse.mockRejectedValue(new Error("Parse error on line 1"));
    expect(await renderDiagram("graph ???")).toEqual({ error: "Parse error on line 1" });
  });
});

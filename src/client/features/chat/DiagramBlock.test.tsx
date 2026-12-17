// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderDiagram = vi.fn();
vi.mock("../../lib/diagram", () => ({ renderDiagram: (s: string) => renderDiagram(s) }));

const { MarkdownView } = await import("./MarkdownView");
const { shouldFit } = await import("./DiagramBlock");

const SOURCE = "graph TD\n  A[Start] --> B[Done]";
const reply = (closed = true) => `Here:\n\n\`\`\`mermaid\n${SOURCE}\n${closed ? "```\n\nAfter." : ""}`;

beforeEach(() => {
  renderDiagram.mockReset();
  renderDiagram.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Start</text></svg>' });
});
afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-theme");
});

describe("DiagramBlock (S38)", () => {
  it("shows the source while the block streams, and draws nothing until it closes", async () => {
    render(<MarkdownView source={reply(false)} streaming />);
    await new Promise((r) => setTimeout(r, 20));
    expect(renderDiagram).not.toHaveBeenCalled();
    expect(document.querySelector("pre code")?.textContent).toBe(SOURCE);
  });

  it("draws a finished diagram in place, with a text alternative, between the surrounding Markdown", async () => {
    render(<MarkdownView source={reply()} />);
    const img = await screen.findByRole("img", { name: "Flowchart with Start, Done" });
    expect(img.querySelector("svg text")?.textContent).toBe("Start");
    expect(img.getAttribute("tabindex")).toBe("0");
    const md = document.querySelector(".md");
    expect(md?.firstElementChild?.textContent?.trim()).toBe("Here:");
    expect(md?.lastElementChild?.textContent?.trim()).toBe("After.");
    expect(renderDiagram).toHaveBeenCalledWith(SOURCE);
  });

  it("switches between diagram and source, copies the source and downloads the SVG", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<MarkdownView source={reply()} />);
    await screen.findByRole("img");
    const toggle = screen.getByRole("button", { name: "Source" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("img")).toBeNull();
    expect(document.querySelector("pre code")?.textContent).toBe(SOURCE);
    fireEvent.click(toggle);
    expect(screen.getByRole("img")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy source" })));
    expect(writeText).toHaveBeenCalledWith(SOURCE);
    fireEvent.click(screen.getByRole("button", { name: "Download SVG" }));
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it("shows the source with a short note when the diagram can't be drawn, and the reply carries on", async () => {
    renderDiagram.mockResolvedValue({ error: "Parse error" });
    render(<MarkdownView source={reply()} />);
    await screen.findByText("Couldn't draw this diagram, so here's its source.");
    expect(document.querySelector("pre code")?.textContent).toBe(SOURCE);
    expect(screen.getByText("After.")).toBeTruthy();
  });

  it("treats a renderer that fails to load like an invalid diagram", async () => {
    renderDiagram.mockRejectedValue(new Error("offline"));
    render(<MarkdownView source={reply()} />);
    await screen.findByText("Couldn't draw this diagram, so here's its source.");
  });

  it("draws again in the new theme's colours when the theme changes", async () => {
    render(<MarkdownView source={reply()} />);
    await screen.findByRole("img");
    expect(renderDiagram).toHaveBeenCalledTimes(1);
    document.documentElement.setAttribute("data-theme", "dark");
    await waitFor(() => expect(renderDiagram).toHaveBeenCalledTimes(2));
  });
});

describe("fitting a diagram to its column (S47)", () => {
  it("shrinks a diagram a little wider than its column, and leaves narrow or much wider ones alone", () => {
    expect(shouldFit(800, 700)).toBe(true);
    expect(shouldFit(1000, 750)).toBe(true);
    expect(shouldFit(1000, 749)).toBe(false);
    expect(shouldFit(600, 700)).toBe(false);
    expect(shouldFit(700, 700)).toBe(false);
    expect(shouldFit(Number.NaN, 700)).toBe(false);
    expect(shouldFit(800, 0)).toBe(false);
  });

  it("marks the drawn diagram to fit when its column is a little narrower than it", async () => {
    renderDiagram.mockResolvedValue({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="800"><text>Start</text></svg>',
    });
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    try {
      render(<MarkdownView source={reply()} />);
      const img = await screen.findByRole("img", { name: "Flowchart with Start, Done" });
      await waitFor(() => expect(img.hasAttribute("data-fit")).toBe(true));
      width.mockReturnValue(400);
      cleanup();
      render(<MarkdownView source={reply()} />);
      const wide = await screen.findByRole("img", { name: "Flowchart with Start, Done" });
      await new Promise((r) => setTimeout(r, 20));
      expect(wide.hasAttribute("data-fit")).toBe(false);
    } finally {
      width.mockRestore();
    }
  });
});

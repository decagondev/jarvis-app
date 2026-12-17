// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownView } from "./MarkdownView";

afterEach(cleanup);

describe("MarkdownView (S36)", () => {
  it("draws code blocks with their language and a Copy button that copies just the code", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<MarkdownView source={"Try:\n\n```py\nprint('hi')\n```\n\nThen `run`."} />);
    expect(screen.getByText("Python")).toBeTruthy();
    expect(document.querySelector("pre code.language-py")?.textContent).toBe("print('hi')");
    const copy = screen.getByRole("button", { name: "Copy Python code" });
    await act(async () => fireEvent.click(copy));
    expect(writeText).toHaveBeenCalledWith("print('hi')");
    expect(copy.textContent).toBe("Copied");
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("Copied");
    expect(document.querySelector(".code-head")?.hasAttribute("data-no-speak")).toBe(true);
  });

  it("names an unlabelled block's button plainly", () => {
    render(<MarkdownView source={"```\nx\n```"} />);
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });

  it("holds back a lone table header only while streaming", () => {
    const { rerender } = render(<MarkdownView source={"Intro\n\n| a | b |"} streaming />);
    expect(document.querySelector(".md")?.textContent?.trim()).toBe("Intro");
    rerender(<MarkdownView source={"Intro\n\n| a | b |"} />);
    expect(document.querySelector(".md")?.textContent).toContain("| a | b |");
  });

  it("keeps unchanged blocks' DOM nodes while a reply streams", () => {
    const { rerender } = render(<MarkdownView source={"First.\n\nSecond"} streaming />);
    const first = document.querySelector(".md-block");
    rerender(<MarkdownView source={"First.\n\nSecond grows"} streaming />);
    expect(document.querySelector(".md-block")).toBe(first);
    expect(document.querySelector(".md")?.textContent).toContain("Second grows");
  });

  it("still escapes raw HTML from the model", () => {
    render(<MarkdownView source={"<script>alert(1)</script> <b>x</b>"} />);
    expect(document.querySelector("script, b")).toBeNull();
  });
});

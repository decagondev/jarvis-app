// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("highlights a code block once its fence closes, keeping its text exactly (S37)", async () => {
    // Warm the highlighter, so "not highlighted while streaming" can't pass just because it's still loading.
    const { highlightCode } = await import("../../lib/highlight");
    await highlightCode("const x = 1;", "ts");
    const { rerender } = render(<MarkdownView source={"```ts\nconst a = 1; // one\n"} streaming />);
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector(".code-block[data-highlighted]")).toBeNull();
    rerender(<MarkdownView source={"```ts\nconst a = 1; // one\n```"} />);
    await waitFor(() => expect(document.querySelector(".code-block[data-highlighted]")).not.toBeNull());
    const code = document.querySelector("pre code");
    expect(code?.textContent).toBe("const a = 1; // one");
    expect(code?.querySelector('span[style*="--shiki-token-keyword"]')?.textContent).toBe("const");
  });

  it("leaves unknown languages plain", async () => {
    render(<MarkdownView source={"```cobol\nDISPLAY 'HI'.\n```"} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector(".code-block[data-highlighted]")).toBeNull();
    expect(screen.getByText("cobol")).toBeTruthy();
  });

  it("numbers the lines of long blocks and lets them wrap, without changing the copied text", async () => {
    const body = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\n");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<MarkdownView source={`\`\`\`text\n${body}\n\`\`\``} />);
    const pre = document.querySelector("pre");
    expect(pre?.classList.contains("numbered")).toBe(true);
    expect(document.querySelectorAll(".code-line")).toHaveLength(12);
    expect(document.querySelector("pre code")?.textContent).toBe(body);
    const wrap = screen.getByRole("button", { name: "Wrap" });
    expect(wrap.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(wrap);
    expect(wrap.getAttribute("aria-pressed")).toBe("true");
    expect(pre?.classList.contains("wrap")).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Copy/ })));
    expect(writeText).toHaveBeenCalledWith(body);
  });

  it("gives blocks of up to ten lines no numbers or wrap toggle", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `l${i}`).join("\n");
    render(<MarkdownView source={`\`\`\`text\n${ten}\n\`\`\``} />);
    expect(document.querySelector("pre")?.classList.contains("numbered")).toBe(false);
    expect(screen.queryByRole("button", { name: "Wrap" })).toBeNull();
  });

  it("draws maths with KaTeX after the block renders, and keeps prices as text (S39)", async () => {
    render(<MarkdownView source={"Area $\\pi r^2$, price $5 and $10."} />);
    await waitFor(() => expect(document.querySelector("[data-math=drawn] .katex")).not.toBeNull());
    expect(document.querySelector(".md")?.textContent).toContain("price $5 and $10.");
  });
});

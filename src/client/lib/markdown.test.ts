import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown (untrusted model output)", () => {
  it("renders ordinary Markdown", () => {
    const html = renderMarkdown("**bold** and `code`\n\n- one\n- two\n\n```js\nlet a = 1 < 2;\n```");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("let a = 1 &lt; 2;");
  });

  it.each([
    ["<script>alert(1)</script>", "<script"],
    ['<img src=x onerror="alert(1)">', "<img"],
    ['<a href="javascript:alert(1)">x</a>', "<a href"],
    ["[click](javascript:alert(1))", "javascript:"],
    ["[click](data:text/html,<script>alert(1)</script>)", "data:"],
    ["![pic](https://tracker.example.com/p.png)", "<img"],
    ['<iframe src="https://evil.example.com"></iframe>', "<iframe"],
  ])("neutralises %s", (input, forbidden) => {
    expect(renderMarkdown(input).toLowerCase()).not.toContain(forbidden);
  });

  it("keeps safe links, opening them in a new tab without a referrer", () => {
    const html = renderMarkdown("[docs](https://example.com/a?b=1)");
    expect(html).toContain('href="https://example.com/a?b=1"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("drops relative links but keeps their text", () => {
    expect(renderMarkdown("[home](/settings)")).not.toContain("<a");
    expect(renderMarkdown("[home](/settings)")).toContain("home");
  });
});

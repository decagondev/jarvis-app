// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findSpokenRange } from "./highlight";

const reply = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};

describe("findSpokenRange (S17)", () => {
  it("finds a spoken sentence across Markdown formatting and links", () => {
    const root = reply('<p>Sure. Here is <strong>bold</strong> and <a href="https://x.test">a guide</a>. Done.</p>');
    expect(findSpokenRange(root, "Here is bold and a guide.")?.range.toString()).toBe("Here is bold and a guide");
    expect(findSpokenRange(root, "Sure.")?.range.toString()).toBe("Sure");
  });

  it("matches list items and table rows whose spoken form adds or drops punctuation", () => {
    const root = reply("<ul><li>Fast mode</li><li>Careful mode</li></ul><table><tr><td>A</td><td>1</td></tr></table>");
    expect(findSpokenRange(root, "Careful mode.")?.range.toString()).toBe("Careful mode");
    expect(findSpokenRange(root, "A, 1.")?.range.toString()).toBe("A1");
  });

  it("never matches a code block's header (its language and Copy button)", () => {
    const root = reply(
      '<div class="code-head" data-no-speak=""><span>Python</span><button>Copy</button></div><p>Copy the Python file.</p>',
    );
    const found = findSpokenRange(root, "Python");
    expect(found?.range.startContainer.parentElement?.tagName).toBe("P");
    expect(findSpokenRange(reply('<div data-no-speak=""><span>Copy</span></div>'), "Copy")).toBeNull();
  });

  it("finds the next occurrence of a repeated sentence, and nothing for text not on screen", () => {
    const root = reply("<p>Yes. No. Yes.</p>");
    const first = findSpokenRange(root, "Yes.");
    const second = findSpokenRange(root, "Yes.", first?.end);
    expect(second?.start).toBeGreaterThan(first?.start ?? 0);
    expect(findSpokenRange(root, "The code is on screen.")).toBeNull();
    expect(findSpokenRange(root, "...")).toBeNull();
  });
});

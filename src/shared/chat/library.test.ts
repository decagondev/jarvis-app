import { describe, expect, it } from "vitest";
import type { ConversationDetail } from "../validators/conversations";
import { autoTitle, exportFileName, snippetFor, toJson, toMarkdown } from "./library";

describe("autoTitle (S45)", () => {
  it("keeps the subject and drops greetings and request phrasing", () => {
    expect(autoTitle("Hey Jarvis, can you please explain how TCP handshakes work?")).toBe(
      "Explain how TCP handshakes work",
    );
    expect(autoTitle("I want you to write a haiku about rain")).toBe("Write a haiku about rain");
    expect(autoTitle("help me plan a trip to Lisbon in May. We like food.")).toBe("Plan a trip to Lisbon in May");
    expect(autoTitle("Okay so tell me a joke")).toBe("A joke");
  });

  it("is at most seven words and 48 characters, cut at a word", () => {
    expect(autoTitle("one two three four five six seven eight nine")).toBe("One two three four five six seven");
    const long = autoTitle("Internationalisation considerations for multilingual applications everywhere");
    expect(long.length).toBeLessThanOrEqual(48);
    expect(long).toBe("Internationalisation considerations for");
    expect(autoTitle("a".repeat(80))).toHaveLength(48);
  });

  it("leaves out code and markdown marks", () => {
    expect(autoTitle("Why does `map` fail here?\n```js\nconst x = [1].map()\n```")).toBe("Why does map fail here");
    expect(autoTitle("**Bold** idea: _rockets_")).toBe("Bold idea: rockets");
    expect(autoTitle("```js\nfoo() // broken\n```\nwhy does this fail")).toBe("Why does this fail");
    expect(autoTitle("look at this ```py\nprint(1)")).toBe("Look at this");
  });

  it("uses the reply's heading, then its first sentence, when the message says almost nothing", () => {
    expect(autoTitle("hi", "## Getting started\n\nHello!")).toBe("Getting started");
    expect(autoTitle("Hello", "Hi there, how can I help today? Ask away.")).toBe("Hi there, how can I help today");
    expect(autoTitle("thanks!", "")).toBe("Thanks");
    expect(autoTitle("", "")).toBe("New conversation");
    expect(autoTitle("   ")).toBe("New conversation");
  });

  it("keeps a one-word message when the reply has nothing better", () => {
    expect(autoTitle("Pancakes", "```\n```")).toBe("Pancakes");
  });
});

describe("snippetFor (S45)", () => {
  it("returns the match in context with its position, ignoring case", () => {
    const m = snippetFor("m1", "Try   Lisbon in May", "lisbon");
    expect(m).toEqual({ messageId: "m1", snippet: "Try Lisbon in May", start: 4, length: 6 });
    expect(m && m.snippet.slice(m.start, m.start + m.length)).toBe("Lisbon");
  });

  it("trims long text on both sides with ellipses", () => {
    const text = `${"a ".repeat(100)}needle${" b".repeat(100)}`;
    const m = snippetFor("m1", text, "needle");
    expect(m?.snippet.startsWith("…")).toBe(true);
    expect(m?.snippet.endsWith("…")).toBe(true);
    expect(m && m.snippet.slice(m.start, m.start + m.length)).toBe("needle");
    expect(m?.snippet).toHaveLength(1 + 40 + 6 + 80 + 1);
  });

  it("has no leading ellipsis at the start, nor a trailing one at the end", () => {
    expect(snippetFor("m", "needle at the start", "needle")?.snippet).toBe("needle at the start");
    expect(snippetFor("m", "ends with needle", "needle")).toMatchObject({ snippet: "ends with needle", start: 10 });
  });

  it("is null without a match or a query", () => {
    expect(snippetFor("m", "hello", "bye")).toBeNull();
    expect(snippetFor("m", "hello", "")).toBeNull();
  });
});

const detail: ConversationDetail = {
  id: "c1",
  title: "Lisbon: in May!",
  assistantId: null,
  pinned: false,
  createdAt: Date.UTC(2026, 4, 1, 9, 30),
  updatedAt: Date.UTC(2026, 4, 1, 9, 31),
  messages: [
    {
      id: "m1",
      role: "user",
      content: "Where should I go?",
      partial: false,
      modelId: null,
      providerKind: null,
      ttftMs: null,
      createdAt: Date.UTC(2026, 4, 1, 9, 30),
      attachments: [{ id: "a1", kind: "image", name: "map.png", mime: "image/png", size: 10 }],
    },
    {
      id: "m2",
      role: "assistant",
      content: "Try this:\n\n```mermaid\ngraph TD; A-->B\n```\n\n$$e^{i\\pi}+1=0$$",
      partial: true,
      modelId: "gpt-x",
      providerKind: "openai",
      ttftMs: 100,
      createdAt: Date.UTC(2026, 4, 1, 9, 31),
      tools: [{ id: "t", name: "web_search", runs: "server", ok: true, args: null, summary: "" }],
    },
    {
      id: "m3",
      role: "assistant",
      content: "  ",
      partial: false,
      modelId: null,
      providerKind: null,
      ttftMs: null,
      createdAt: Date.UTC(2026, 4, 1, 9, 32),
    },
  ],
};

describe("exports (S45)", () => {
  it("writes Markdown with code, diagrams and maths kept as source", () => {
    const md = toMarkdown(detail, "Ada");
    expect(md).toBe(
      [
        "# Lisbon: in May!",
        "_Started 2026-05-01 09:30 UTC_",
        "## You · 2026-05-01 09:30",
        "- Attached: map.png",
        "Where should I go?",
        "## Ada · 2026-05-01 09:31",
        "Try this:\n\n```mermaid\ngraph TD; A-->B\n```\n\n$$e^{i\\pi}+1=0$$",
        "## Ada · 2026-05-01 09:32",
        "_(no text)_",
      ]
        .join("\n\n")
        .concat("\n"),
    );
    expect(toMarkdown(detail)).toContain("## Jarvis · ");
  });

  it("writes JSON with what each message used, and no attachment bytes", () => {
    const json = JSON.parse(toJson(detail));
    expect(json).toMatchObject({ id: "c1", title: "Lisbon: in May!", createdAt: "2026-05-01T09:30:00.000Z" });
    expect(json.updatedAt).toBe("2026-05-01T09:31:00.000Z");
    expect(json.messages[0]).toEqual({
      role: "user",
      content: "Where should I go?",
      createdAt: "2026-05-01T09:30:00.000Z",
      attachments: [{ name: "map.png", kind: "image", size: 10 }],
    });
    expect(json.messages[1]).toMatchObject({ partial: true, model: "gpt-x", tools: ["web_search"] });
    expect(json.messages[2]).toEqual({ role: "assistant", content: "  ", createdAt: "2026-05-01T09:32:00.000Z" });
  });

  it("makes a safe file name from the title", () => {
    expect(exportFileName("Lisbon: in May!", "md")).toBe("lisbon-in-may.md");
    expect(exportFileName("Café “quotes”\r\n", "json")).toBe("cafe-quotes.json");
    expect(exportFileName("???", "md")).toBe("conversation.md");
    expect(exportFileName(`${"ab ".repeat(30)}`, "md")).toMatch(/^[a-z0-9-]{1,60}\.md$/);
    expect(exportFileName(`${"ab ".repeat(30)}`, "md").endsWith("-.md")).toBe(false);
  });
});

// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildCommands, filterCommands } from "./commands";
import { isMacPlatform, shortcutFor, shortcutList } from "./keys";

const key = (over: Partial<Parameters<typeof shortcutFor>[0]>) =>
  shortcutFor({
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: null,
    ...over,
  });

describe("shortcuts (S28)", () => {
  it("maps the documented keys", () => {
    expect(key({ code: "KeyK", key: "k", ctrlKey: true })).toBe("palette");
    expect(key({ code: "KeyK", key: "k", metaKey: true })).toBe("palette");
    expect(key({ code: "KeyN", key: "˜", altKey: true })).toBe("new-conversation");
    expect(key({ code: "KeyA", key: "å", altKey: true })).toBe("switch-assistant");
    expect(key({ key: "/" })).toBe("focus-message");
    expect(key({ key: "?", shiftKey: true })).toBe("help");
  });

  it("maps the message actions (S46), even while typing", () => {
    const box = document.createElement("textarea");
    expect(key({ code: "KeyE", altKey: true, target: box })).toBe("edit");
    expect(key({ code: "KeyR", altKey: true })).toBe("regenerate");
    expect(key({ code: "KeyR", altKey: true, shiftKey: true })).toBe("regenerate-with");
    expect(key({ code: "BracketLeft", altKey: true })).toBe("previous-version");
    expect(key({ code: "BracketRight", altKey: true })).toBe("next-version");
    expect(key({ code: "KeyE", altKey: true, shiftKey: true })).toBeNull();
    expect(key({ code: "KeyR", altKey: true, ctrlKey: true })).toBeNull();
    expect(key({ code: "BracketLeft", altKey: true, shiftKey: true })).toBeNull();
    expect(key({ code: "BracketRight", altKey: true, metaKey: true })).toBeNull();
    expect(key({ code: "KeyR" })).toBeNull();
    const listed = shortcutList(false).map((s) => s.keys.join("+"));
    expect(listed).toEqual(expect.arrayContaining(["Alt+E", "Alt+R", "Alt+Shift+R", "Alt+[", "Alt+]"]));
  });

  it("leaves typing, repeats and other combinations alone", () => {
    const box = document.createElement("textarea");
    expect(key({ key: "/", target: box })).toBeNull();
    expect(key({ key: "/", target: document.createElement("button") })).toBe("focus-message");
    expect(key({ code: "KeyK", ctrlKey: true, repeat: true })).toBeNull();
    expect(key({ code: "KeyK", ctrlKey: true, shiftKey: true })).toBeNull();
    expect(key({ code: "KeyN", altKey: true, ctrlKey: true })).toBeNull();
    expect(key({ key: "k" })).toBeNull();
  });

  it("labels keys for the platform", () => {
    expect(isMacPlatform("MacIntel")).toBe(true);
    expect(isMacPlatform("Win32")).toBe(false);
    expect(shortcutList(true)[0].keys).toEqual(["⌘", "K"]);
    expect(shortcutList(false)[3].keys).toEqual(["Alt", "N"]);
  });
});

describe("commands (S28)", () => {
  const commands = buildCommands({
    assistants: [
      { id: "a1", name: "Jarvis" },
      { id: "a2", name: "Coder" },
    ],
    activeId: "a1",
  });

  it("offers every other assistant, each settings tab, the themes and help", () => {
    const labels = commands.map((c) => c.label);
    expect(labels).toContain("Switch to Coder");
    expect(labels).not.toContain("Switch to Jarvis");
    expect(labels.filter((l) => l.startsWith("Settings: "))).toHaveLength(6);
    expect(labels).toContain("Theme: Dark");
    expect(labels).toContain("Keyboard shortcuts");
  });

  it("offers each message action (S46)", () => {
    expect(commands.filter((c) => c.action.type === "message").map((c) => c.id)).toEqual([
      "message:edit",
      "message:regenerate",
      "message:regenerate-with",
      "message:previous-version",
      "message:next-version",
    ]);
    expect(filterCommands(commands, "compare").map((c) => c.id)).toEqual([
      "message:regenerate-with",
      "message:previous-version",
      "message:next-version",
    ]);
  });

  it("filters by every word, in labels, groups and keywords", () => {
    expect(filterCommands(commands, "").length).toBe(commands.length);
    expect(filterCommands(commands, "switch cod").map((c) => c.id)).toEqual(["assistant:a2"]);
    expect(filterCommands(commands, "COST").map((c) => c.id)).toEqual(["settings:usage"]);
    expect(filterCommands(commands, "dark").map((c) => c.id)).toEqual(["theme:dark"]);
    expect(filterCommands(commands, "zzz")).toEqual([]);
  });
});

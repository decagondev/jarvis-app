// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import { Shortcuts } from "./Shortcuts";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

const ASSISTANTS = [
  { id: "jarvis", name: "Jarvis", systemPrompt: "x" },
  { id: "coder", name: "Coder", systemPrompt: "y" },
];

const puts = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter(([input, init]) => init?.method === "PUT" && String(input).includes("/api/settings"))
    .map(([, init]) => JSON.parse(String(init?.body)));

const press = (init: KeyboardEventInit, target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });

function renderShortcuts() {
  return renderWithProviders(
    <main>
      <Shortcuts />
      <textarea aria-label="Message Jarvis" data-message-box />
    </main>,
  );
}

describe("command palette and shortcuts (S28)", () => {
  it("opens with Ctrl+K, filters as you type, and runs the chosen command with Enter", async () => {
    const fetchMock = stubApi({ assistants: ASSISTANTS });
    renderShortcuts();
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    const box = within(dialog).getByRole("combobox", { name: "Search commands" });
    await waitFor(() => expect(within(dialog).getByRole("option", { name: /Switch to Coder/ })).toBeTruthy());
    expect(within(dialog).queryByRole("option", { name: /Switch to Jarvis/ })).toBeNull();
    fireEvent.change(box, { target: { value: "dark" } });
    expect(within(dialog).getAllByRole("option")).toHaveLength(1);
    expect(box.getAttribute("aria-activedescendant")).toBe(within(dialog).getByRole("option").id);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ theme: "dark" }));
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("Search conversations focuses the conversation search and asks the shell to show it (S45)", async () => {
    stubApi({ assistants: ASSISTANTS });
    renderWithProviders(
      <main>
        <Shortcuts />
        <input type="search" aria-label="Search conversations" data-conversation-search defaultValue="old" />
      </main>,
    );
    const asked = vi.fn();
    window.addEventListener("jarvis:search-conversations", asked);
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    const box = within(dialog).getByRole("combobox", { name: "Search commands" });
    fireEvent.change(box, { target: { value: "search conv" } });
    expect(
      within(dialog)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Search conversationsConversation"]);
    fireEvent.keyDown(box, { key: "Enter" });
    const search = screen.getByRole("searchbox", { name: "Search conversations" }) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(search));
    expect(asked).toHaveBeenCalledTimes(1);
    expect([search.selectionStart, search.selectionEnd]).toEqual([0, 3]);
    window.removeEventListener("jarvis:search-conversations", asked);
  });

  it("keeps trying to focus the search box while it can't take focus yet (the drawer opening)", async () => {
    stubApi({ assistants: ASSISTANTS });
    renderWithProviders(
      <main>
        <Shortcuts />
        <input type="search" aria-label="Search conversations" data-conversation-search disabled />
      </main>,
    );
    const search = screen.getByRole("searchbox", { name: "Search conversations" }) as HTMLInputElement;
    window.addEventListener("jarvis:search-conversations", () => setTimeout(() => (search.disabled = false), 30), {
      once: true,
    });
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "search conv" } });
    fireEvent.keyDown(within(dialog).getByRole("combobox"), { key: "Enter" });
    await waitFor(() => expect(document.activeElement).toBe(search));
  });

  it("moves through results with the arrow keys and says when nothing matches", async () => {
    stubApi({ assistants: ASSISTANTS });
    renderShortcuts();
    fireEvent.click(screen.getByRole("button", { name: /Commands/ }));
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    const box = within(dialog).getByRole("combobox");
    fireEvent.change(box, { target: { value: "settings" } });
    const options = within(dialog).getAllByRole("option");
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(options.at(-1)?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(window.location.pathname).toBe("/settings/account");
    fireEvent.click(screen.getByRole("button", { name: /Commands/ }));
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "zzz" } });
    expect(within(dialog).getByRole("status").textContent).toBe("No matching commands");
  });

  it("sends the message actions to the open conversation, from keys and the palette (S46)", async () => {
    stubApi({ assistants: ASSISTANTS });
    renderShortcuts();
    const seen: string[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent<string>).detail);
    window.addEventListener("jarvis:message-action", listen);
    await press({ key: "r", code: "KeyR", altKey: true });
    await press({ key: "R", code: "KeyR", altKey: true, shiftKey: true });
    await press({ key: "e", code: "KeyE", altKey: true });
    await press({ key: "[", code: "BracketLeft", altKey: true });
    await press({ key: "]", code: "BracketRight", altKey: true });
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "edit my last" } });
    fireEvent.keyDown(within(dialog).getByRole("combobox"), { key: "Enter" });
    window.removeEventListener("jarvis:message-action", listen);
    expect(seen).toEqual(["regenerate", "regenerate-with", "edit", "previous-version", "next-version", "edit"]);
  });

  it("leaves keys typed inside an open dialog to that dialog", async () => {
    stubApi({ assistants: ASSISTANTS });
    renderShortcuts();
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    const box = within(dialog).getByRole("combobox") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "dark" } });
    await press({ key: "a", code: "KeyA", altKey: true }, box);
    await press({ key: "n", code: "KeyN", altKey: true }, box);
    expect(box.value).toBe("dark");
    expect(window.location.pathname).toBe("/");
  });

  it("Alt+A narrows to assistants and switching saves the choice", async () => {
    const fetchMock = stubApi({ assistants: ASSISTANTS });
    renderShortcuts();
    await press({ key: "a", code: "KeyA", altKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Commands" });
    await waitFor(() =>
      expect(
        within(dialog)
          .getAllByRole("option")
          .map((o) => o.textContent),
      ).toEqual(["Switch to CoderAssistants"]),
    );
    fireEvent.click(within(dialog).getByRole("option"));
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ assistantId: "coder" }));
  });

  it("Alt+N starts a new conversation, / goes to the message box, ? shows the shortcuts", async () => {
    stubApi();
    renderShortcuts();
    window.history.replaceState(null, "", "/c/abc");
    await press({ key: "˜", code: "KeyN", altKey: true });
    expect(window.location.pathname).toBe("/");
    await press({ key: "/" });
    expect(document.activeElement).toBe(screen.getByLabelText("Message Jarvis"));
    // Typing "?" in the box is just typing.
    await press({ key: "?" }, screen.getByLabelText("Message Jarvis"));
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    await press({ key: "?" });
    const help = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(help).getByRole("row", { name: /Hold to talk/ })).toBeTruthy();
    expect(within(help).getByRole("row", { name: /New conversation/ })).toBeTruthy();
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

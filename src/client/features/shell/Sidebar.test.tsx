// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import { Sidebar } from "./Sidebar";

const CONVS = [
  { id: "a", title: "Planning a trip", createdAt: 1, updatedAt: 3, assistantId: null, pinned: false },
  { id: "b", title: "Pancake recipes", createdAt: 1, updatedAt: 2, assistantId: null, pinned: false },
];

function renderSidebar(currentId: string | null = "a") {
  return renderWithProviders(
    <nav aria-label="Conversations">
      <Sidebar currentId={currentId} />
    </nav>,
  );
}

beforeEach(() => window.history.replaceState(null, "", "/c/a"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("conversation sidebar (S11)", () => {
  it("lists conversations as links, marking the open one", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    const list = await screen.findByRole("list", { name: "Conversation history" });
    const links = within(list).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Planning a trip", "/c/a"],
      ["Pancake recipes", "/c/b"],
    ]);
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(links[1].getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "New conversation" }).getAttribute("href")).toBe("/");
  });

  it("searches", async () => {
    const fetchMock = stubApi({ conversations: CONVS });
    renderSidebar();
    await screen.findByText("Pancake recipes");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search conversations" }), { target: { value: "pan" } });
    await waitFor(() => expect(screen.queryByText("Planning a trip")).toBeNull());
    expect(screen.getByText("Pancake recipes")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("q=pan"))).toBe(true);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search conversations" }), { target: { value: "zzz" } });
    expect(await screen.findByText("No conversations match “zzz”.")).toBeTruthy();
  });

  it("renames through a dialog", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: "Actions for “Pancake recipes”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Rename “Pancake recipes”" }));
    expect(screen.queryByRole("link", { name: "Export “Pancake recipes” as JSON" })).toBeNull();
    const dialog = await screen.findByRole("dialog", { name: "Rename conversation", hidden: true });
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Crêpes" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save", hidden: true }));
    expect(await screen.findByRole("link", { name: "Crêpes" })).toBeTruthy();
  });

  it("deletes after confirming, leaving the open conversation for a new one", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: "Actions for “Planning a trip”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete “Planning a trip”" }));
    expect(screen.queryByRole("link", { name: "Export “Planning a trip” as JSON" })).toBeNull();
    const dialog = await screen.findByRole("dialog", { name: "Delete conversation?", hidden: true });
    expect(dialog.textContent).toContain("cannot be undone");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Planning a trip" })).toBeNull());
    expect(window.location.pathname).toBe("/");
  });

  it("shows a row's actions on request, one row at a time (S45)", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    const more = await screen.findByRole("button", { name: "Actions for “Planning a trip”" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Pin “Planning a trip”" })).toBeNull();
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(String(more.getAttribute("aria-controls")))?.hidden).toBe(false);
    expect(
      (await screen.findByRole("link", { name: "Export “Planning a trip” as Markdown" })).getAttribute("href"),
    ).toBe("/api/conversations/a/export?format=md");
    expect(screen.getByRole("link", { name: "Export “Planning a trip” as JSON" }).getAttribute("href")).toBe(
      "/api/conversations/a/export?format=json",
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions for “Pancake recipes”" }));
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Actions for “Pancake recipes”" }));
    expect(screen.queryByRole("button", { name: "Pin “Pancake recipes”" })).toBeNull();
  });

  it("pins a conversation into its own group at the top, and unpins it (S45)", async () => {
    const fetchMock = stubApi({ conversations: CONVS });
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: "Actions for “Pancake recipes”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pin “Pancake recipes”" }));
    const pinned = await screen.findByRole("list", { name: "Pinned conversations" });
    expect(within(pinned).getByRole("link").textContent).toBe("Pancake recipes");
    const history = screen.getByRole("list", { name: "Conversation history" });
    expect(
      within(history)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Planning a trip"]);
    expect(screen.getByRole("heading", { name: "Pinned" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recent" })).toBeTruthy();
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ pinned: true });
    // The actions close once it's done.
    expect(screen.queryByRole("button", { name: "Unpin “Pancake recipes”" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Actions for “Pancake recipes”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Unpin “Pancake recipes”" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Pinned conversations" })).toBeNull());
    expect(screen.queryByRole("heading", { name: "Recent" })).toBeNull();
  });

  it("drops the Recent heading when every conversation is pinned", async () => {
    stubApi({ conversations: CONVS.map((c) => ({ ...c, pinned: true })) });
    renderSidebar();
    await screen.findByRole("list", { name: "Pinned conversations" });
    expect(screen.queryByRole("heading", { name: "Recent" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Conversation history" })).toBeNull();
  });

  it("shows search results in one list, pinned or not, with the match marked and linked (S45)", async () => {
    const match = { messageId: "m 7", snippet: "…try Lisbon in May…", start: 5, length: 6 };
    stubApi({ conversations: [{ ...CONVS[0], pinned: true, match }, CONVS[1]] });
    renderSidebar();
    await screen.findByRole("list", { name: "Pinned conversations" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search conversations" }), { target: { value: "plan" } });
    const results = await screen.findByRole("list", { name: "Conversation history" });
    await waitFor(() => expect(screen.queryByRole("list", { name: "Pinned conversations" })).toBeNull());
    const link = within(results).getByRole("link");
    expect(link.getAttribute("href")).toBe("/c/a?m=m%207");
    expect(link.querySelector("mark")?.textContent).toBe("Lisbon");
    expect(link.textContent).toBe("Planning a trip…try Lisbon in May…");
  });

  it("has no axe violations", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    await screen.findByText("Pancake recipes");
    fireEvent.click(screen.getByRole("button", { name: "Actions for “Pancake recipes”" }));
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

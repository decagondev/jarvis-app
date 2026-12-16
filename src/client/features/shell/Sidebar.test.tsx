// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import { Sidebar } from "./Sidebar";

const CONVS = [
  { id: "a", title: "Planning a trip", createdAt: 1, updatedAt: 3, assistantId: null },
  { id: "b", title: "Pancake recipes", createdAt: 1, updatedAt: 2, assistantId: null },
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
    fireEvent.click(await screen.findByRole("button", { name: "Rename “Pancake recipes”" }));
    const dialog = screen.getByRole("dialog", { name: "Rename conversation", hidden: true });
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Crêpes" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save", hidden: true }));
    expect(await screen.findByRole("link", { name: "Crêpes" })).toBeTruthy();
  });

  it("deletes after confirming, leaving the open conversation for a new one", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: "Delete “Planning a trip”" }));
    const dialog = screen.getByRole("dialog", { name: "Delete conversation?", hidden: true });
    expect(dialog.textContent).toContain("cannot be undone");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Planning a trip" })).toBeNull());
    expect(window.location.pathname).toBe("/");
  });

  it("has no axe violations", async () => {
    stubApi({ conversations: CONVS });
    renderSidebar();
    await screen.findByText("Pancake recipes");
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

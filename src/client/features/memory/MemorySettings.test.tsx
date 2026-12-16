// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemoryView } from "../../../shared/validators/memories";
import { ToastProvider } from "../../components/Toast";
import { renderWithProviders } from "../../test-utils/render";
import { MemorySettings } from "./MemorySettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stub(initial: MemoryView[]) {
  let rows = [...initial];
  const calls: { method: string; path: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path: url.pathname, body });
      if (url.pathname === "/api/assistants") {
        return Response.json({
          assistants: [{ id: "diary", name: "Diary" }],
          activeId: "diary",
        });
      }
      if (url.pathname === "/api/memories" && method === "GET") return Response.json({ memories: rows });
      if (url.pathname === "/api/memories" && method === "DELETE") {
        const deleted = rows.length;
        rows = [];
        return Response.json({ deleted });
      }
      const id = url.pathname.split("/")[3];
      if (method === "PATCH") {
        rows = rows.map((r) => (r.id === id ? { ...r, content: body.content.trim() } : r));
        return Response.json(rows.find((r) => r.id === id));
      }
      if (method === "DELETE") {
        rows = rows.filter((r) => r.id !== id);
        return new Response(null, { status: 204 });
      }
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

const MEMS: MemoryView[] = [
  { id: "m1", content: "Prefers tea", assistantId: null, createdAt: 1, updatedAt: Date.UTC(2026, 11, 16) },
  { id: "m2", content: "Ran 5k on Monday", assistantId: "diary", createdAt: 1, updatedAt: Date.UTC(2026, 11, 15) },
];

const renderMemory = () =>
  renderWithProviders(
    <ToastProvider>
      <main>
        <MemorySettings />
      </main>
    </ToastProvider>,
  );

describe("Settings → Memory (S24)", () => {
  it("lists every memory with who can see it, with no accessibility violations", async () => {
    stub(MEMS);
    renderMemory();
    const list = await screen.findByRole("list", { name: "Memories" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("p")?.textContent)).toEqual(["Prefers tea", "Ran 5k on Monday"]);
    expect(within(items[0]).getByText(/^Shared ·/)).toBeTruthy();
    await waitFor(() => expect(within(items[1]).getByText(/^Only Diary ·/)).toBeTruthy());
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("edits a memory in place, refusing an empty one", async () => {
    const calls = stub(MEMS);
    renderMemory();
    fireEvent.click(await screen.findByRole("button", { name: "Edit memory: Prefers tea" }));
    const box = screen.getByLabelText("Edit memory");
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("A memory can't be empty")).toBeTruthy();
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([]);
    fireEvent.change(box, { target: { value: "Prefers green tea" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Prefers green tea")).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")).toEqual({
      method: "PATCH",
      path: "/api/memories/m1",
      body: { content: "Prefers green tea" },
    });
  });

  it("deletes one memory, and clears all after asking", async () => {
    const calls = stub(MEMS);
    renderMemory();
    fireEvent.click(await screen.findByRole("button", { name: "Delete memory: Prefers tea" }));
    await waitFor(() => expect(screen.queryByText("Prefers tea")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    const dialog = await screen.findByRole("dialog", { name: "Clear all memories?" });
    expect(within(dialog).getByText(/deletes all 1 memory, for every assistant/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear all" }));
    await screen.findByText("Nothing remembered yet");
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual([
      "/api/memories/m1",
      "/api/memories",
    ]);
  });
});

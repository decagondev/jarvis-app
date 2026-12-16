// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../shared/validators/connections";
import { ToastProvider } from "../../components/Toast";
import { renderWithProviders } from "../../test-utils/render";
import { ProvidersSettings } from "./ProvidersSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Call = { method: string; path: string; body?: Record<string, unknown> };

/** An in-memory connections API that masks keys like the server does. */
function stubConnectionsApi(opts: { testStatus?: number; testBody?: unknown } = {}) {
  let rows: ConnectionView[] = [];
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init);
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const text = await req.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    calls.push({ method, path: url.pathname, body });
    const id = url.pathname.split("/")[3];
    if (url.pathname === "/api/connections" && method === "GET") return Response.json(rows);
    if (url.pathname === "/api/connections" && method === "POST") {
      const key = String(body?.apiKey);
      const row: ConnectionView = {
        id: `c${rows.length + 1}`,
        kind: "openai",
        label: String(body?.label),
        keyHint: `${key.slice(0, 3)}…${key.slice(-4)}`,
        createdAt: 1,
        updatedAt: 1,
      };
      rows = [row, ...rows];
      return Response.json(row, { status: 201 });
    }
    if (url.pathname.endsWith("/test"))
      return Response.json(opts.testBody ?? { status: "ok", latencyMs: 42 }, { status: opts.testStatus ?? 200 });
    if (method === "PATCH") {
      rows = rows.map((r) => (r.id === id ? { ...r, ...(body?.label ? { label: String(body.label) } : {}) } : r));
      return Response.json(rows.find((r) => r.id === id));
    }
    if (method === "DELETE") {
      rows = rows.filter((r) => r.id !== id);
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function renderProviders() {
  return renderWithProviders(
    <ToastProvider>
      <ProvidersSettings />
    </ToastProvider>,
  );
}

async function addConnection(label = "Work", key = "sk-proj-0123456789abcd") {
  fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
  const dialog = screen.getByRole("dialog", { name: "Add a connection" });
  fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: label } });
  fireEvent.change(within(dialog).getByLabelText("API key"), { target: { value: key } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
}

describe("Providers settings (S06)", () => {
  it("shows an empty state, then adds an OpenAI connection showing only the masked key", async () => {
    const calls = stubConnectionsApi();
    renderProviders();
    expect(await screen.findByText("No providers connected")).toBeTruthy();
    await addConnection();
    expect(await screen.findByRole("heading", { name: "Work" })).toBeTruthy();
    expect(screen.getByText("OpenAI · key sk-…abcd")).toBeTruthy();
    expect(document.body.textContent).not.toContain("0123456789");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      kind: "openai",
      label: "Work",
      apiKey: "sk-proj-0123456789abcd",
    });
  });

  it("validates the form inline before sending anything", async () => {
    const calls = stubConnectionsApi();
    renderProviders();
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    const dialog = screen.getByRole("dialog", { name: "Add a connection" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const key = within(dialog).getByLabelText("API key");
    expect(key.getAttribute("aria-invalid")).toBe("true");
    expect(within(dialog).getByText("Enter an API key")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("tests a connection and announces the result", async () => {
    stubConnectionsApi();
    renderProviders();
    await addConnection();
    fireEvent.click(await screen.findByRole("button", { name: "Test Work" }));
    expect(await screen.findByText("Connected (42 ms)")).toBeTruthy();
  });

  it("shows a rejected key as an error", async () => {
    stubConnectionsApi({ testBody: { status: "auth_error", message: "The provider rejected the API key." } });
    renderProviders();
    await addConnection();
    fireEvent.click(await screen.findByRole("button", { name: "Test Work" }));
    expect(await screen.findByText("Key rejected: The provider rejected the API key.")).toBeTruthy();
  });

  it("renames without resending the key, and deletes after confirming", async () => {
    const calls = stubConnectionsApi();
    renderProviders();
    await addConnection();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Work" }));
    const edit = screen.getByRole("dialog", { name: "Edit Work" });
    expect((within(edit).getByLabelText("New API key") as HTMLInputElement).value).toBe("");
    expect(within(edit).getByText("Current key: sk-…abcd")).toBeTruthy();
    fireEvent.change(within(edit).getByLabelText("Name"), { target: { value: "Home" } });
    fireEvent.click(within(edit).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Home" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ label: "Home" });

    fireEvent.click(screen.getByRole("button", { name: "Delete Home" }));
    const confirm = screen.getByRole("dialog", { name: "Delete Home?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No providers connected")).toBeTruthy();
  });

  it("has no axe violations with a connection listed", async () => {
    stubConnectionsApi();
    renderProviders();
    await addConnection();
    await screen.findByRole("heading", { name: "Work" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

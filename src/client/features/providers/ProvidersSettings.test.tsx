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
function stubConnectionsApi(opts: { testStatus?: number; testBody?: unknown; ollamaUp?: boolean } = {}) {
  let rows: ConnectionView[] = [];
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init);
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const text = await req.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    calls.push({ method, path: `${url.host === "localhost:11434" ? "ollama:" : ""}${url.pathname}`, body });
    // A local Ollama the page calls directly (S12); down means a CORS failure or nothing listening.
    if (url.host === "localhost:11434") {
      if (!opts.ollamaUp) throw new TypeError("Failed to fetch");
      return Response.json({ models: [{ name: "llama3.2" }, { name: "qwen3" }] });
    }
    const id = url.pathname.split("/")[3];
    if (url.pathname === "/api/connections" && method === "GET") return Response.json(rows);
    if (url.pathname === "/api/connections" && method === "POST") {
      if (String(body?.baseUrl ?? "").includes("127.0.0.1")) {
        return Response.json(
          { error: "invalid_input", field: "baseUrl", message: "Private addresses cannot be reached." },
          { status: 400 },
        );
      }
      const key = body?.apiKey ? String(body.apiKey) : null;
      const row: ConnectionView = {
        id: `c${rows.length + 1}`,
        kind: (body?.kind as ConnectionView["kind"]) ?? "openai",
        label: String(body?.label),
        baseUrl: body?.baseUrl ? String(body.baseUrl) : null,
        transport: body?.transport === "browser" ? "browser" : "server",
        headerNames: Object.keys((body?.headers as object) ?? {}),
        keyHint: key ? `${key.slice(0, 3)}…${key.slice(-4)}` : null,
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
    expect(within(edit).getByText("Current key: sk-…abcd. Leave blank to keep it.")).toBeTruthy();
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

  it("offers every provider and adapts the form to a custom OpenAI-compatible server", async () => {
    const calls = stubConnectionsApi();
    renderProviders();
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    const dialog = screen.getByRole("dialog", { name: "Add a connection" });
    const select = within(dialog).getByLabelText("Provider") as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual([
      "OpenAI",
      "Anthropic",
      "OpenRouter",
      "Groq",
      "xAI Grok",
      "Ollama",
      "Custom (OpenAI-compatible)",
      "ElevenLabs",
    ]);
    expect(within(dialog).queryByLabelText("Base URL")).toBeNull();
    fireEvent.change(select, { target: { value: "custom" } });
    fireEvent.change(within(dialog).getByLabelText("Base URL"), { target: { value: "https://llm.example.com/v1" } });
    fireEvent.change(within(dialog).getByLabelText("Extra headers (optional)"), {
      target: { value: "X-Gateway-Token: abc" },
    });
    expect(within(dialog).getByLabelText("API key (optional)")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Custom (OpenAI-compatible) · https://llm.example.com/v1 · key none")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      kind: "custom",
      label: "Custom (OpenAI-compatible)",
      baseUrl: "https://llm.example.com/v1",
      headers: { "X-Gateway-Token": "abc" },
      transport: "server",
    });
  });

  it("adds a browser-direct Ollama with no key field, and checks it from the browser (S12)", async () => {
    const calls = stubConnectionsApi({ ollamaUp: true });
    renderProviders();
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    const dialog = screen.getByRole("dialog", { name: "Add a connection" });
    fireEvent.change(within(dialog).getByLabelText("Provider"), { target: { value: "ollama" } });
    expect(within(dialog).getByLabelText("API key (optional)")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: /From this browser/ }));
    expect(within(dialog).queryByLabelText(/API key/)).toBeNull();
    expect(within(dialog).getByText(/OLLAMA_ORIGINS/)).toBeTruthy();
    const url = within(dialog).getByLabelText("Base URL") as HTMLInputElement;
    expect(url.placeholder).toBe("http://localhost:11434/v1");
    fireEvent.change(url, { target: { value: "http://localhost:11434/v1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Ollama · http://localhost:11434/v1 · from this browser")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      kind: "ollama",
      label: "Ollama",
      baseUrl: "http://localhost:11434/v1",
      transport: "browser",
    });
    expect(await screen.findByText(/Reachable from this browser \(2 models, \d+ ms\)/)).toBeTruthy();
    // The test goes from the page to Ollama, never through the server's test route.
    fireEvent.click(screen.getByRole("button", { name: "Test Ollama" }));
    await waitFor(() => expect(calls.filter((c) => c.path === "ollama:/api/tags").length).toBe(2));
    expect(calls.some((c) => c.path.endsWith("/test"))).toBe(false);
  });

  it("explains how to let the browser reach Ollama when it cannot (S12)", async () => {
    stubConnectionsApi({ ollamaUp: false });
    renderProviders();
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    const dialog = screen.getByRole("dialog", { name: "Add a connection" });
    fireEvent.change(within(dialog).getByLabelText("Provider"), { target: { value: "ollama" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /From this browser/ }));
    fireEvent.change(within(dialog).getByLabelText("Base URL"), { target: { value: "http://localhost:11434/v1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const status = await screen.findByText(/Not reachable from this browser/);
    expect(status.textContent).toContain("OLLAMA_ORIGINS=http://localhost");
    expect(status.className).toContain("text-danger");
  });

  it("shows the server's refusal of a private base URL on the field", async () => {
    stubConnectionsApi();
    renderProviders();
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    const dialog = screen.getByRole("dialog", { name: "Add a connection" });
    fireEvent.change(within(dialog).getByLabelText("Provider"), { target: { value: "ollama" } });
    const baseUrl = within(dialog).getByLabelText("Base URL");
    fireEvent.change(baseUrl, { target: { value: "https://127.0.0.1:11434/v1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Private addresses cannot be reached.")).toBeTruthy();
    expect(baseUrl.getAttribute("aria-invalid")).toBe("true");
  });
});

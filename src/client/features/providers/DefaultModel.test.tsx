// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../shared/validators/connections";
import { ToastProvider } from "../../components/Toast";
import { renderWithProviders } from "../../test-utils/render";
import { DefaultModel } from "./DefaultModel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CONN = (id: string, kind: ConnectionView["kind"], label: string): ConnectionView => ({
  id,
  kind,
  label,
  transport: "server",
  baseUrl: null,
  keyHint: "sk-…abcd",
  headerNames: [],
  createdAt: 1,
  updatedAt: 1,
});
const CONNECTIONS = [CONN("c1", "openrouter", "Router"), CONN("c2", "groq", "Fast")];

const MODELS = {
  fetchedAt: 1_800_000_000_000,
  models: [
    {
      id: "meta/llama-3.3-70b",
      label: "Llama 3.3 70B",
      contextWindow: 131072,
      supportsTools: true,
      supportsVision: false,
      pricing: { inputPerMTok: 0.13, outputPerMTok: 0.4 },
    },
    { id: "anthropic/claude-sonnet", label: "Claude Sonnet", supportsTools: true, supportsVision: true },
    ...Array.from({ length: 60 }, (_, i) => ({ id: `filler-${i}`, label: `Filler ${i}` })),
  ],
};

function stub(opts: { refreshError?: boolean; failPut?: boolean } = {}) {
  let settings = { theme: "system", defaultConnectionId: null as string | null, defaultModelId: null as string | null };
  const puts: unknown[] = [];
  const modelCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init);
      const url = new URL(req.url);
      if (url.pathname === "/api/connections" && req.method === "GET") return Response.json(CONNECTIONS);
      if (url.pathname === "/api/settings" && req.method === "GET") return Response.json(settings);
      if (url.pathname === "/api/settings" && req.method === "PUT" && opts.failPut) {
        return Response.json({ error: "unavailable" }, { status: 503 });
      }
      if (url.pathname === "/api/settings" && req.method === "PUT") {
        const body = await req.json();
        puts.push(body);
        settings = { ...settings, ...body };
        return Response.json(settings);
      }
      if (url.pathname.endsWith("/models")) {
        modelCalls.push(url.search);
        if (url.search.includes("refresh") && opts.refreshError) {
          return Response.json({ ...MODELS, error: { kind: "auth", message: "The provider rejected the API key." } });
        }
        return Response.json(MODELS);
      }
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return { puts, modelCalls };
}

function renderDefault() {
  return renderWithProviders(
    <ToastProvider>
      <DefaultModel connections={CONNECTIONS} />
    </ToastProvider>,
  );
}

describe("default model and model picker (S08)", () => {
  it("picks a connection, then a model from the searchable list, saving both", async () => {
    const { puts } = stub();
    renderDefault();
    expect(await screen.findByText("No default model chosen yet.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Connection"), { target: { value: "c1" } });
    await screen.findByText("62 models · updated", { exact: false });
    expect(screen.getByText("Showing 50 of 62. Search to narrow the list.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "llama" } });
    const radio = screen.getByRole("radio", { name: /Llama 3.3 70B/ });
    const item = radio.closest("label") as HTMLElement;
    expect(within(item).getByText("Tools")).toBeTruthy();
    expect(within(item).getByText("131k context")).toBeTruthy();
    expect(within(item).getByText("$0.13 in / $0.4 out per M tokens")).toBeTruthy();
    fireEvent.click(radio);
    expect(await screen.findByText("New conversations use meta/llama-3.3-70b on Router.")).toBeTruthy();
    expect(puts).toEqual([
      { defaultConnectionId: "c1", defaultModelId: null },
      { defaultConnectionId: "c1", defaultModelId: "meta/llama-3.3-70b" },
    ]);
  });

  it("accepts a model id typed by hand", async () => {
    const { puts } = stub();
    renderDefault();
    fireEvent.change(await screen.findByLabelText("Connection"), { target: { value: "c2" } });
    fireEvent.change(await screen.findByLabelText("Or enter a model id"), { target: { value: " my-finetune " } });
    fireEvent.click(screen.getByRole("button", { name: "Use this model" }));
    expect(await screen.findByText("New conversations use my-finetune on Fast.")).toBeTruthy();
    expect(screen.getByText("Entered by hand")).toBeTruthy();
    expect(puts.at(-1)).toEqual({ defaultConnectionId: "c2", defaultModelId: "my-finetune" });
  });

  it("refreshes on demand and shows a failed refresh without losing the list", async () => {
    const { modelCalls } = stub({ refreshError: true });
    renderDefault();
    fireEvent.change(await screen.findByLabelText("Connection"), { target: { value: "c1" } });
    await screen.findByText("62 models · updated", { exact: false });
    fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("rejected the API key");
    expect(screen.getByRole("radio", { name: /Claude Sonnet/ })).toBeTruthy();
    expect(modelCalls).toEqual(["", "?refresh=1"]);
  });

  it("has no axe violations with the picker open", async () => {
    stub();
    renderDefault();
    fireEvent.change(await screen.findByLabelText("Connection"), { target: { value: "c1" } });
    await screen.findByText("62 models · updated", { exact: false });
    await waitFor(() => expect(screen.getAllByRole("radio").length).toBeGreaterThan(0));
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("checks the chosen model at once, before the save finishes (BUG-015)", async () => {
    stub();
    renderDefault();
    fireEvent.change(await screen.findByLabelText("Connection"), { target: { value: "c1" } });
    const radio = (await screen.findByRole("radio", { name: /Claude Sonnet/ })) as HTMLInputElement;
    fireEvent.click(radio);
    expect(radio.checked).toBe(true);
  });

  it("rolls back and explains when saving the default fails", async () => {
    stub({ failPut: true });
    renderDefault();
    fireEvent.change(await screen.findByLabelText("Connection"), { target: { value: "c1" } });
    expect(await screen.findByText("Your default model could not be saved. Try again.")).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Connection") as HTMLSelectElement).value).toBe(""));
  });
});

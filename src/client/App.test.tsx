// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App walking skeleton", () => {
  it("shows that the API and database are connected", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "ok", db: "connected", timestamp: "2026-12-15T00:00:00.000Z" })),
    );
    renderApp();
    expect(screen.getByRole("heading", { name: "Jarvis" })).toBeTruthy();
    expect(await screen.findByText("API online · database connected")).toBeTruthy();
  });

  it("shows a clear message when the database is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "error", db: "disconnected" }, { status: 503 })),
    );
    renderApp();
    expect(await screen.findByText("API online · database unreachable")).toBeTruthy();
  });

  it("shows a clear message when the API cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    renderApp();
    expect(await screen.findByText("API unreachable")).toBeTruthy();
  });
});

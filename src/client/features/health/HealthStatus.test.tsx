// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test-utils/render";
import { HealthStatus } from "./HealthStatus";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HealthStatus", () => {
  it("shows a clear message when the database is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "error", db: "disconnected" }, { status: 503 })),
    );
    renderWithProviders(<HealthStatus />);
    expect(await screen.findByText("API online · database unreachable")).toBeTruthy();
  });

  it("shows a clear message when the API cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    renderWithProviders(<HealthStatus />);
    expect(await screen.findByText("API unreachable")).toBeTruthy();
  });
});

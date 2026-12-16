// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { ADA, fakeAuthService, renderWithProviders } from "./test-utils/render";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ status: "ok", db: "connected", timestamp: "2026-12-15T00:00:00.000Z" })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("asks a signed-out visitor to sign in", async () => {
    renderWithProviders(<App />, fakeAuthService());
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("shows the signed-in user and the API health", async () => {
    renderWithProviders(<App />, fakeAuthService({ user: ADA }));
    expect(await screen.findByText("Ada")).toBeTruthy();
    expect(await screen.findByText("API online · database connected")).toBeTruthy();
  });

  it("returns to the sign-in screen after signing out", async () => {
    const auth = fakeAuthService({ user: ADA });
    renderWithProviders(<App />, auth);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("goes straight into the app after signing in", async () => {
    renderWithProviders(<App />, fakeAuthService());
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});

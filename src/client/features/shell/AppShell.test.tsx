// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/Toast";
import { navigate } from "../../lib/router";
import { stubApi } from "../../test-utils/fetch";
import { ADA, renderWithProviders } from "../../test-utils/render";
import { AppShell } from "./AppShell";

function renderShell(onSignOut = vi.fn()) {
  return renderWithProviders(
    <ToastProvider>
      <AppShell user={ADA} onSignOut={onSignOut} />
    </ToastProvider>,
  );
}

async function axeViolations(): Promise<string[]> {
  // jsdom has no layout, so colour contrast is checked from the tokens instead (tokens.test.ts).
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  document.documentElement.removeAttribute("data-theme");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("AppShell (S05)", () => {
  it("has the landmarks, a skip link to main and the assistant stage", async () => {
    stubApi();
    renderShell();
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Conversations" })).toBeTruthy();
    expect(screen.getByRole("main").id).toBe("main");
    expect(screen.getByRole("link", { name: "Skip to main content" }).getAttribute("href")).toBe("#main");
    expect(await screen.findByRole("heading", { name: "Hello, Ada." })).toBeTruthy();
    expect(await screen.findByText("No conversations yet")).toBeTruthy();
  });

  it("has no axe violations on the stage or on settings", async () => {
    stubApi();
    renderShell();
    await screen.findByText("API online · database connected");
    expect(await axeViolations()).toEqual([]);
    act(() => navigate("/settings/account"));
    await screen.findByRole("tab", { name: "Account" });
    expect(await axeViolations()).toEqual([]);
  });

  it("opens the conversations drawer with focus inside, and closes it by button or Escape", () => {
    stubApi();
    renderShell();
    const toggle = screen.getByRole("button", { name: "Conversations" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const close = screen.getByRole("button", { name: "Close conversations" });
    expect(screen.getByRole("navigation", { name: "Conversations" }).contains(close)).toBe(true);
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("opens the drawer for Search conversations on phones only (S45)", () => {
    stubApi();
    let wide = false;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q === "(min-width: 768px)" }));
    renderShell();
    const toggle = screen.getByRole("button", { name: "Conversations" });
    wide = true;
    act(() => {
      window.dispatchEvent(new Event("jarvis:search-conversations"));
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    wide = false;
    act(() => {
      window.dispatchEvent(new Event("jarvis:search-conversations"));
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("sends /settings to the first tab and moves between tabs with the keyboard", async () => {
    stubApi();
    renderShell();
    act(() => navigate("/settings"));
    const providers = await screen.findByRole("tab", { name: "Providers" });
    expect(window.location.pathname).toBe("/settings/providers");
    expect(providers.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(providers, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Voice" }).getAttribute("aria-selected")).toBe("true");
    expect(window.location.pathname).toBe("/settings/voice");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Voice" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "Account" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Account" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Providers" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Providers");
  });

  it("saves the theme to the account and applies it to the page", async () => {
    const fetchMock = stubApi({ theme: "system" });
    renderShell();
    act(() => navigate("/settings/account"));
    fireEvent.click(await screen.findByRole("radio", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "PUT")).toBe(true),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Match my device" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("checks the chosen theme at once, before the save finishes", async () => {
    stubApi({ theme: "system" });
    renderShell();
    act(() => navigate("/settings/account"));
    const dark = await screen.findByRole("radio", { name: "Dark" });
    await screen.findByRole("radio", { name: "Match my device", checked: true });
    fireEvent.click(dark);
    expect((dark as HTMLInputElement).checked).toBe(true);
  });

  it("puts the theme back and says so when saving fails", async () => {
    stubApi({ theme: "light", failPut: true });
    renderShell();
    act(() => navigate("/settings/account"));
    const light = await screen.findByRole("radio", { name: "Light", checked: true });
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("light"));
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(await screen.findByText("Your theme could not be saved. Try again.")).toBeTruthy();
    await waitFor(() => expect((light as HTMLInputElement).checked).toBe(true));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("applies a theme saved on another device when the app loads", async () => {
    stubApi({ theme: "dark" });
    renderShell();
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("dark"));
  });
});

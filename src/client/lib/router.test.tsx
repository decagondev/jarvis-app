// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Link, matchPath, navigate, usePathname } from "./router";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

function Where() {
  return <p>at {usePathname()}</p>;
}

describe("router", () => {
  it("matches patterns and extracts params", () => {
    expect(matchPath("/settings/:tab", "/settings/voice")).toEqual({ tab: "voice" });
    expect(matchPath("/settings/:tab", "/settings")).toBeNull();
    expect(matchPath("/", "/")).toEqual({});
  });

  it("re-renders on navigate, Link clicks and back/forward", () => {
    render(
      <>
        <Where />
        <Link to="/settings/account">Account</Link>
      </>,
    );
    expect(screen.getByText("at /")).toBeTruthy();
    act(() => navigate("/settings/voice"));
    expect(screen.getByText("at /settings/voice")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Account" }));
    expect(screen.getByText("at /settings/account")).toBeTruthy();
    act(() => {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByText("at /")).toBeTruthy();
  });
});

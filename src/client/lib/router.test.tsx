// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Link, matchPath, navigate, usePathname, useSearchParam } from "./router";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

function Found() {
  return <p>found {useSearchParam("m") ?? "none"}</p>;
}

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

  it("reads query parameters and navigates between URLs that differ only in their query (S45)", () => {
    render(<Found />);
    expect(screen.getByText("found none")).toBeTruthy();
    act(() => navigate("/c/a?m=x1"));
    expect(screen.getByText("found x1")).toBeTruthy();
    act(() => navigate("/c/a"));
    expect(window.location.search).toBe("");
    expect(screen.getByText("found none")).toBeTruthy();
    const length = window.history.length;
    act(() => navigate("/c/a"));
    expect(window.history.length).toBe(length);
  });
});

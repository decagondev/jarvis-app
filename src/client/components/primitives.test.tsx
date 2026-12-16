// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";
import { EmptyState } from "./EmptyState";
import { ErrorBoundary } from "./ErrorBoundary";
import { ToastProvider, useToast } from "./Toast";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Trigger({ tone }: { tone?: "info" | "error" }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show("Saved", tone)}>
      go
    </button>
  );
}

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <Dialog open={open} title="Delete provider?" onClose={() => setOpen(false)}>
        <p>This cannot be undone.</p>
      </Dialog>
    </>
  );
}

let shouldThrow = true;
function Flaky() {
  if (shouldThrow) throw new Error("boom");
  return <p>recovered</p>;
}

describe("Toast", () => {
  it("announces messages in a polite live region and auto-dismisses info", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider timeoutMs={1000}>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByRole("status").textContent).toContain("Saved");
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.getByRole("status").textContent).not.toContain("Saved");
  });

  it("keeps errors until dismissed", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider timeoutMs={1000}>
        <Trigger tone="error" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("go"));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("status").textContent).toContain("Saved");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.getByRole("status").textContent).not.toContain("Saved");
  });
});

describe("Dialog", () => {
  it("opens as a labelled dialog and closes", () => {
    render(<Harness />);
    fireEvent.click(screen.getByText("open"));
    const dialog = screen.getByRole("dialog", { name: "Delete provider?" });
    expect(dialog.hasAttribute("open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog.hasAttribute("open")).toBe(false);
  });
});

describe("EmptyState", () => {
  it("renders a heading, description and action", () => {
    render(
      <EmptyState title="Nothing here" action={<button type="button">Add</button>}>
        Add one to begin.
      </EmptyState>,
    );
    expect(screen.getByRole("heading", { name: "Nothing here" })).toBeTruthy();
    expect(screen.getByText("Add one to begin.")).toBeTruthy();
  });
});

describe("ErrorBoundary", () => {
  it("contains a crash and recovers on retry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shouldThrow = true;
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("recovered")).toBeTruthy();
  });
});

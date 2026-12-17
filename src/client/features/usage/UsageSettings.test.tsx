// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { summarizeUsage, type UsageEvent } from "../../../shared/usage/summary";
import { reportFirstAudio } from "../../lib/usage-client";
import { renderWithProviders } from "../../test-utils/render";
import { UsageSettings } from "./UsageSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = Date.UTC(2026, 11, 16, 12);
const EVENTS: UsageEvent[] = [
  {
    id: "1",
    kind: "chat",
    transport: "server",
    provider: "openai",
    model: "gpt-4o",
    inputTokens: 12_000,
    outputTokens: 800,
    audioSeconds: null,
    characters: null,
    attachments: 3,
    ttftMs: 420,
    totalMs: 1800,
    firstAudioMs: 900,
    costUsd: 0.038,
    createdAt: at,
  },
  {
    id: "2",
    kind: "chat",
    transport: "server",
    provider: "custom",
    model: "my-model",
    inputTokens: 50,
    outputTokens: 10,
    audioSeconds: null,
    characters: null,
    ttftMs: 200,
    totalMs: 600,
    firstAudioMs: null,
    costUsd: null,
    createdAt: at,
  },
  {
    id: "3",
    kind: "tts",
    transport: "server",
    provider: "openai",
    model: null,
    inputTokens: null,
    outputTokens: null,
    audioSeconds: null,
    characters: 1500,
    ttftMs: null,
    totalMs: null,
    firstAudioMs: 640,
    costUsd: 0.0225,
    createdAt: at,
  },
];

function stub(events: UsageEvent[]) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const days = Number(new URL(url, "http://x").searchParams.get("days"));
      return Response.json({
        days,
        timeZone: "UTC",
        pricesAsOf: "December 2026",
        truncated: false,
        ...summarizeUsage(events),
      });
    }),
  );
  return urls;
}

const render = () =>
  renderWithProviders(
    <main>
      <UsageSettings />
    </main>,
  );

describe("Settings → Usage (S26)", () => {
  it("shows totals, cost estimates with unpriced turns, latency and speech, with no accessibility violations", async () => {
    stub(EVENTS);
    render();
    const totals = await screen.findByLabelText("Totals");
    expect(totals.textContent).toContain("Turns2");
    expect(totals.textContent).toContain("3 attachments sent");
    expect(totals.textContent).toContain("12.1K / 810");
    expect(totals.textContent).toContain("$0.06");
    expect(totals.textContent).toContain("1 without a known price");
    const models = screen.getByRole("table", { name: "By provider and model" });
    const gpt = within(models).getByRole("row", { name: /OpenAI gpt-4o/ });
    expect(gpt.textContent).toContain("420 ms / 420 ms");
    expect(gpt.textContent).toContain("900 ms / 900 ms");
    expect(within(models).getByRole("row", { name: /Custom my-model/ }).textContent).toContain("No price known");
    const speech = screen.getByRole("table", { name: "Speech on the server" });
    expect(within(speech).getByRole("row", { name: /OpenAI/ }).textContent).toContain("1,500 characters");
    expect(within(speech).getByRole("row", { name: /OpenAI/ }).textContent).toContain("640 ms / 640 ms");
    expect(within(speech).getByRole("columnheader", { name: /First audio/ })).toBeTruthy();
    expect(screen.getByText(/Costs are estimates from list prices \(December 2026\)/)).toBeTruthy();
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("changes the period, and the export link follows it", async () => {
    const urls = stub(EVENTS);
    render();
    await screen.findByRole("table", { name: "By day" });
    expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).toBe("/api/usage/export?days=30");
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "7" } });
    await screen.findByRole("table", { name: "By day" });
    expect(urls.at(-1)).toMatch(/^\/api\/usage\?days=7&timeZone=/);
    expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).toBe("/api/usage/export?days=7");
  });

  it("says when there's nothing yet", async () => {
    stub([]);
    render();
    expect(await screen.findByText("No usage yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("reporting time to first audio (S26)", () => {
  it("retries while the turn's usage is still being saved, then gives up quietly", async () => {
    const statuses = [404, 204];
    const fetchMock = vi.fn(async () => new Response(null, { status: statuses.shift() ?? 404 }));
    const wait = vi.fn(async () => {});
    expect(await reportFirstAudio("conv1", 912.4, fetchMock, wait)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({
      conversationId: "conv1",
      ms: 912,
    });
    const never = vi.fn(async () => new Response(null, { status: 404 }));
    expect(await reportFirstAudio("conv1", 500, never, wait)).toBe(false);
    expect(never).toHaveBeenCalledTimes(3);
    const refused = vi.fn(async () => new Response(null, { status: 400 }));
    expect(await reportFirstAudio("conv1", 500, refused, wait)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
  });
});

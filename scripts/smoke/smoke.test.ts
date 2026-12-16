import { describe, expect, it, vi } from "vitest";
// @ts-expect-error -- plain ESM script without type declarations
import { checkHealth, parseSmokeArgs } from "./health.mjs";

const healthy = () => Response.json({ status: "ok", db: "connected", timestamp: "2026-12-15T00:00:00.000Z" });

describe("smoke: health check", () => {
  it("passes when /api/health reports ok and connected", async () => {
    const fetchImpl = vi.fn(async () => healthy());
    const r = await checkHealth("https://jarvis.example.workers.dev/", { fetchImpl, retries: 0 });
    expect(r).toMatchObject({ ok: true });
    expect(fetchImpl).toHaveBeenCalledWith("https://jarvis.example.workers.dev/api/health", expect.anything());
  });

  it("fails with the reason when the database is down", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ status: "error", db: "disconnected" }, { status: 503 }));
    const r = await checkHealth("http://localhost:5173", { fetchImpl, retries: 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/503/);
  });

  it("fails when the page is not the API (e.g. the SPA answered)", async () => {
    const fetchImpl = vi.fn(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    const r = await checkHealth("http://localhost:5173", { fetchImpl, retries: 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/JSON/);
  });

  it("retries network errors before giving up (a fresh deploy can take a moment)", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(healthy());
    const r = await checkHealth("http://localhost:5173", { fetchImpl, retries: 2, delayMs: 0 });
    expect(r.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reads --url from the arguments, defaulting to the local dev server", () => {
    expect(parseSmokeArgs([])).toEqual({ url: "http://localhost:5173" });
    expect(parseSmokeArgs(["--", "--url", "https://x.workers.dev"])).toEqual({ url: "https://x.workers.dev" });
    expect(parseSmokeArgs(["--url=https://y.workers.dev"])).toEqual({ url: "https://y.workers.dev" });
  });
});

import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api";

describe("typed Hono RPC client", () => {
  it("calls GET /api/health and returns the typed body", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("http://localhost/api/health");
      return Response.json({ status: "ok", db: "connected", timestamp: "2026-12-15T00:00:00.000Z" });
    });
    const client = createApiClient("http://localhost", fetchMock as typeof fetch);
    const res = await client.api.health.$get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

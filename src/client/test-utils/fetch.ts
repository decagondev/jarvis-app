import { vi } from "vitest";

/** A fetch stub for the app's API: health OK, settings stored in memory. Returns the mock for assertions. */
export function stubApi(initial: { theme?: "system" | "light" | "dark"; failPut?: boolean } = {}) {
  let settings: Record<string, unknown> = {
    theme: initial.theme ?? "system",
    defaultConnectionId: null,
    defaultModelId: null,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), "http://localhost");
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (url.pathname === "/api/health")
      return Response.json({ status: "ok", db: "connected", timestamp: "2026-12-16T00:00:00Z" });
    if (url.pathname === "/api/settings" && method === "GET") return Response.json(settings);
    if (url.pathname === "/api/settings" && method === "PUT" && initial.failPut) {
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    if (url.pathname === "/api/settings" && method === "PUT") {
      const body = init?.body ?? (input instanceof Request ? await input.text() : "{}");
      settings = { ...settings, ...JSON.parse(String(body)) };
      return Response.json(settings);
    }
    if (url.pathname === "/api/connections" && method === "GET") return Response.json([]);
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

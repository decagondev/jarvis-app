import { vi } from "vitest";
import type { ConversationSummary } from "../../shared/validators/conversations";

/** A fetch stub for the app's API: health OK, settings and conversations in memory. Returns the mock. */
export function stubApi(
  initial: {
    theme?: "system" | "light" | "dark";
    failPut?: boolean;
    conversations?: ConversationSummary[];
    voiceAutoSend?: boolean;
    connections?: unknown[];
  } = {},
) {
  let conversations = [...(initial.conversations ?? [])];
  let settings: Record<string, unknown> = {
    theme: initial.theme ?? "system",
    defaultConnectionId: null,
    defaultModelId: null,
    voiceAutoSend: initial.voiceAutoSend ?? true,
    sttEngine: "browser",
    sttConnectionId: null,
    sttModel: null,
    sttLanguage: null,
    ttsAutoSpeak: "after-voice",
    ttsVoice: null,
    ttsRate: 1,
    ttsPitch: 1,
    ttsEngine: "browser",
    ttsConnectionId: null,
    ttsModel: null,
    voiceSilenceMs: 900,
    vadEngine: "auto",
    bargeIn: false,
    wakeWord: false,
    wakeSensitivity: 0.5,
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
    if (url.pathname === "/api/connections" && method === "GET") return Response.json(initial.connections ?? []);
    if (url.pathname === "/api/conversations" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return Response.json(conversations.filter((c) => c.title.toLowerCase().includes(q)));
    }
    const one = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (one && method === "PATCH") {
      const body = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : "{}")));
      const title = String(body.title ?? "").trim();
      if (!title) return Response.json({ error: "invalid" }, { status: 400 });
      conversations = conversations.map((c) => (c.id === one[1] ? { ...c, title } : c));
      return Response.json(conversations.find((c) => c.id === one[1]));
    }
    if (one && method === "DELETE") {
      conversations = conversations.filter((c) => c.id !== one[1]);
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

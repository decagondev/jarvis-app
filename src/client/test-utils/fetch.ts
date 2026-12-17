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
    assistants?: Record<string, unknown>[];
  } = {},
) {
  let conversations = [...(initial.conversations ?? [])];
  const blank = {
    temperature: null,
    connectionId: null,
    modelId: null,
    sttEngine: null,
    sttConnectionId: null,
    ttsEngine: null,
    ttsConnectionId: null,
    ttsVoice: null,
    wakeWord: null,
    tools: null,
    memoryScope: "shared",
    voiceStyle: "conversational",
    speakLimit: "30s",
    speechRate: null,
    createdAt: 1,
    updatedAt: 1,
  };
  let assistants: Record<string, unknown>[] = (
    initial.assistants ?? [{ id: "jarvis", name: "Jarvis", systemPrompt: "You are Jarvis." }]
  ).map((a) => ({ ...blank, ...a }));
  let nextId = 1;
  const readBody = async (input: RequestInfo | URL, init?: RequestInit) =>
    JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : "{}")));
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
    assistantId: null,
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
    if (url.pathname === "/api/assistants" && method === "GET") {
      const activeId = assistants.some((a) => a.id === settings.assistantId) ? settings.assistantId : assistants[0]?.id;
      return Response.json({ assistants, activeId });
    }
    if (url.pathname === "/api/assistants" && method === "POST") {
      const created = { ...blank, ...(await readBody(input, init)), id: `a${nextId++}` };
      assistants = [...assistants, created];
      return Response.json(created, { status: 201 });
    }
    if (url.pathname === "/api/assistants/import" && method === "POST") {
      const file = await readBody(input, init);
      if (file.format !== "jarvis-assistant") return Response.json({ error: "invalid" }, { status: 400 });
      const created = { ...blank, name: file.name, systemPrompt: file.systemPrompt, id: `a${nextId++}` };
      assistants = [...assistants, created];
      return Response.json({ assistant: created, unmatched: file.model ? ["model (Fast)"] : [] }, { status: 201 });
    }
    const assistant = url.pathname.match(/^\/api\/assistants\/([^/]+)(\/export)?$/);
    if (assistant && method === "GET" && assistant[2]) {
      const a = assistants.find((x) => x.id === assistant[1]);
      if (!a) return Response.json({ error: "not_found" }, { status: 404 });
      return Response.json(
        { format: "jarvis-assistant", version: 1, name: a.name, systemPrompt: a.systemPrompt },
        { headers: { "content-disposition": `attachment; filename="${a.name}.jarvis.json"` } },
      );
    }
    if (assistant && method === "PATCH") {
      const patch = await readBody(input, init);
      assistants = assistants.map((a) => (a.id === assistant[1] ? { ...a, ...patch } : a));
      return Response.json(assistants.find((a) => a.id === assistant[1]));
    }
    if (assistant && method === "DELETE") {
      if (assistants.length <= 1) {
        return Response.json({ error: "last_assistant", message: "Keep at least one assistant." }, { status: 409 });
      }
      assistants = assistants.filter((a) => a.id !== assistant[1]);
      if (settings.assistantId === assistant[1]) settings = { ...settings, assistantId: null };
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/connections" && method === "GET") return Response.json(initial.connections ?? []);
    if (url.pathname === "/api/conversations" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return Response.json(conversations.filter((c) => c.title.toLowerCase().includes(q)));
    }
    const one = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (one && method === "PATCH") {
      const body = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : "{}")));
      const title = body.title === undefined ? undefined : String(body.title).trim();
      if (title === "" || (title === undefined && body.pinned === undefined))
        return Response.json({ error: "invalid" }, { status: 400 });
      conversations = conversations.map((c) =>
        c.id === one[1]
          ? { ...c, ...(title ? { title } : {}), ...(body.pinned !== undefined ? { pinned: body.pinned } : {}) }
          : c,
      );
      conversations.sort((a, b) => Number(b.pinned) - Number(a.pinned));
      return Response.json(conversations.find((c) => c.id === one[1]));
    }
    // Showing another version of a reply (S46).
    const version = url.pathname.match(/^\/api\/conversations\/([^/]+)\/messages\/([^/]+)\/active$/);
    if (version && method === "PUT") return Response.json({ id: version[2] });
    if (one && method === "DELETE") {
      conversations = conversations.filter((c) => c.id !== one[1]);
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

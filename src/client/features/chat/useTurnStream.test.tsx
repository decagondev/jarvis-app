// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test-utils/render";
import { ChatPanel } from "./ChatPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const enc = new TextEncoder();
const frame = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);

function stub(transport: "browser" | "server", assistant?: Record<string, unknown>) {
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input), "http://localhost");
      paths.push(`${url.host}${url.pathname}`);
      if (url.pathname === "/api/settings") {
        return Response.json({ theme: "system", defaultConnectionId: "c1", defaultModelId: "llama3.2" });
      }
      if (url.pathname === "/api/assistants") {
        const a = { id: "a1", name: "Jarvis", systemPrompt: "x", connectionId: null, modelId: null, ...assistant };
        return Response.json({ assistants: [a], activeId: "a1" });
      }
      if (url.pathname === "/api/connections") {
        return Response.json([
          {
            id: "c1",
            kind: "ollama",
            label: "My Mac",
            baseUrl: "http://localhost:11434/v1",
            transport,
            keyHint: null,
            headerNames: [],
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: "c2",
            kind: "openai",
            label: "Cloud",
            baseUrl: null,
            transport: "server",
            keyHint: "sk-…1",
            headerNames: [],
            createdAt: 1,
            updatedAt: 1,
          },
        ]);
      }
      if (url.pathname === "/api/conversations/turns") {
        return Response.json({
          conversation: { id: "conv1", title: "Hi", createdAt: 1, updatedAt: 1 },
          history: [{ role: "user", content: "Hi" }],
        });
      }
      if (url.pathname.endsWith("/messages")) return Response.json({}, { status: 201 });
      if (url.host === "localhost:11434" && url.pathname === "/v1/chat/completions") {
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(frame({ choices: [{ delta: { content: "Local hello" } }] }));
            c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "stop" }] }));
            c.close();
          },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.pathname === "/api/chat")
        return Response.json({ error: "no_model", message: "server path" }, { status: 400 });
      void init;
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return paths;
}

async function sendHi(wait = true) {
  // Let the settings and connections queries land before the first turn.
  if (wait) await new Promise((r) => setTimeout(r, 20));
  const box = screen.getByLabelText("Message Jarvis");
  fireEvent.change(box, { target: { value: "Hi" } });
  fireEvent.keyDown(box, { key: "Enter" });
}

describe("where a turn runs (S12)", () => {
  it("calls a browser-direct default connection from the page, never /api/chat", async () => {
    const paths = stub("browser");
    renderWithProviders(
      <main>
        <ChatPanel empty={<p>Say hello</p>} />
      </main>,
    );
    await sendHi();
    expect(await screen.findByText("Local hello")).toBeTruthy();
    expect(paths).toContain("localhost:11434/v1/chat/completions");
    expect(paths).not.toContain("localhost/api/chat");
    expect(window.location.pathname).toBe("/c/conv1");
  });

  it("waits for the connections to load, so a turn sent at once still runs in the page (BUG-029)", async () => {
    const paths = stub("browser");
    renderWithProviders(
      <main>
        <ChatPanel empty={<p>Say hello</p>} />
      </main>,
    );
    await sendHi(false);
    expect(await screen.findByText("Local hello")).toBeTruthy();
    expect(paths).not.toContain("localhost/api/chat");
  });

  it("sends a server connection's turn through /api/chat", async () => {
    const paths = stub("server");
    renderWithProviders(
      <main>
        <ChatPanel empty={<p>Say hello</p>} />
      </main>,
    );
    await sendHi();
    expect((await screen.findByRole("alert")).textContent).toContain("server path");
    expect(paths).toContain("localhost/api/chat");
    expect(paths.some((p) => p.startsWith("localhost:11434"))).toBe(false);
  });

  it("follows the active assistant's own model over the default (S22)", async () => {
    const paths = stub("browser", { connectionId: "c2", modelId: "gpt-x" });
    renderWithProviders(
      <main>
        <ChatPanel empty={<p>Say hello</p>} />
      </main>,
    );
    await sendHi();
    expect((await screen.findByRole("alert")).textContent).toContain("server path");
    expect(paths).toContain("localhost/api/chat");
    expect(paths.some((p) => p.startsWith("localhost:11434"))).toBe(false);
  });
});

describe("a turn sent while settings are saving (BUG-031)", () => {
  it("waits for the save to reach the server before the turn starts", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { renderHook, act } = await import("@testing-library/react");
    const { useSaveSettings } = await import("../settings/useSettings");
    const { useTurnStream } = await import("./useTurnStream");
    const order: string[] = [];
    let finishSave!: () => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input instanceof Request ? input.url : input), "http://localhost");
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        if (url.pathname === "/api/settings" && method === "PUT") {
          order.push("save started");
          await new Promise<void>((r) => {
            finishSave = r;
          });
          order.push("save done");
          return Response.json({ theme: "system", defaultConnectionId: "c1", defaultModelId: "gpt-x" });
        }
        if (url.pathname === "/api/settings")
          return Response.json({ theme: "system", defaultConnectionId: null, defaultModelId: null });
        if (url.pathname === "/api/assistants") return Response.json({ assistants: [], activeId: null });
        if (url.pathname === "/api/connections") return Response.json([]);
        if (url.pathname === "/api/chat") {
          order.push("turn sent");
          return Response.json({ error: "no_model", message: "stop here" }, { status: 400 });
        }
        return Response.json({}, { status: 404 });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({ save: useSaveSettings(), stream: useTurnStream() }), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    act(() => result.current.save.mutate({ defaultModelId: "gpt-x" }));
    await vi.waitFor(() => expect(order).toEqual(["save started"]));
    const turn = (async () => {
      try {
        for await (const _ of result.current.stream({ content: "Hi" }, new AbortController().signal)) {
          // drain
        }
      } catch {
        // the stub answers no_model
      }
    })();
    await new Promise((r) => setTimeout(r, 100));
    expect(order).toEqual(["save started"]);
    finishSave();
    await turn;
    expect(order).toEqual(["save started", "save done", "turn sent"]);
  });
});

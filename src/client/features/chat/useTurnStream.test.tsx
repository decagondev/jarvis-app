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

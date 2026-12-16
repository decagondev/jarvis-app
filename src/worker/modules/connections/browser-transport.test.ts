import { afterEach, describe, expect, it, vi } from "vitest";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
});

async function setup() {
  env = await createTestEnv();
  return (await signUp(env, "ada@example.com")).cookie;
}

const create = (cookie: string, json: Record<string, unknown>) =>
  call(env, "/api/connections", { method: "POST", cookie, json });

const rawRows = () => env.DB.sqlite.prepare("SELECT * FROM provider_connections").all() as Record<string, unknown>[];

describe("browser-direct connections (S12)", () => {
  it("saves a localhost Ollama URL for the browser, with no key on the server", async () => {
    const cookie = await setup();
    const res = await create(cookie, {
      kind: "ollama",
      label: "My Mac",
      baseUrl: "http://localhost:11434/v1/",
      transport: "browser",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      transport: "browser",
      baseUrl: "http://localhost:11434/v1",
      keyHint: null,
      headerNames: [],
    });
    const [row] = rawRows();
    expect(row).toMatchObject({ transport: "browser", key_ciphertext: null, extra_headers: null });
  });

  it("still refuses localhost for a server connection", async () => {
    const cookie = await setup();
    const res = await create(cookie, { kind: "ollama", label: "x", baseUrl: "http://localhost:11434/v1" });
    expect(res.status).toBe(400);
  });

  it("refuses what a browser connection cannot have", async () => {
    const cookie = await setup();
    for (const json of [
      { kind: "openai", label: "x", apiKey: "sk-1234567890", transport: "browser" },
      { kind: "ollama", label: "x", baseUrl: "http://localhost:11434", apiKey: "secret-key-1", transport: "browser" },
      {
        kind: "custom",
        label: "x",
        baseUrl: "http://localhost:8080/v1",
        headers: { "X-A": "1" },
        transport: "browser",
      },
      { kind: "ollama", label: "x", baseUrl: "ftp://localhost:11434", transport: "browser" },
      { kind: "ollama", label: "x", baseUrl: "http://me:pw@localhost:11434", transport: "browser" },
      { kind: "ollama", label: "x", transport: "browser" },
    ]) {
      expect((await create(cookie, json)).status, JSON.stringify(json)).toBe(400);
    }
    expect(rawRows()).toHaveLength(0);
  });

  it("refuses a key or headers on an existing browser connection, and lets its URL change", async () => {
    const cookie = await setup();
    const { id } = await (
      await create(cookie, { kind: "custom", label: "LM", baseUrl: "http://localhost:1234/v1", transport: "browser" })
    ).json();
    const patch = (json: unknown) => call(env, `/api/connections/${id}`, { method: "PATCH", cookie, json });
    expect((await patch({ apiKey: "sk-1234567890" })).status).toBe(400);
    expect((await patch({ headers: { "X-A": "1" } })).status).toBe(400);
    const moved = await patch({ baseUrl: "http://127.0.0.1:1234/v1" });
    expect(moved.status).toBe(200);
    expect((await moved.json()).baseUrl).toBe("http://127.0.0.1:1234/v1");
  });

  it("never calls a browser connection's URL from the server: test, models or chat", async () => {
    const cookie = await setup();
    // A public URL, so only the transport check (not the SSRF guard) can stop the server calling it.
    const { id } = await (
      await create(cookie, {
        kind: "ollama",
        label: "Tunnel",
        baseUrl: "https://ollama.example.com/v1",
        transport: "browser",
      })
    ).json();
    const fetchMock = vi.fn(async () => Response.json({ models: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const results = [
      await call(env, `/api/connections/${id}/test`, { method: "POST", cookie }),
      await call(env, `/api/connections/${id}/models`, { cookie }),
      await call(env, "/api/chat", {
        method: "POST",
        cookie,
        json: { connectionId: id, model: "llama3", content: "hi" },
      }),
    ];
    for (const res of results) {
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ message: expect.stringContaining("runs in your browser") });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const OPENAI_LIST = { data: [{ id: "gpt-4.1-mini" }, { id: "gpt-4.1" }, { id: "text-embedding-3-small" }] };

async function setup(kind = "openai", extra: Record<string, unknown> = { apiKey: "sk-test-0123456789abcd" }) {
  env = await createTestEnv();
  const { cookie } = await signUp(env, "ada@example.com");
  const res = await call(env, "/api/connections", { method: "POST", cookie, json: { kind, label: "C", ...extra } });
  return { cookie, id: (await res.json()).id as string };
}

function stubProvider(body: unknown = OPENAI_LIST, status = 200) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const models = (cookie: string, id: string, refresh = false) =>
  call(env, `/api/connections/${id}/models${refresh ? "?refresh=1" : ""}`, { cookie });

describe("model discovery (S08)", () => {
  it("fetches, filters and caches the model list, then serves the cache", async () => {
    const { cookie, id } = await setup();
    const fetchMock = stubProvider();
    const first = await (await models(cookie, id)).json();
    expect(first.models.map((m: { id: string }) => m.id)).toEqual(["gpt-4.1", "gpt-4.1-mini"]);
    expect(first.fetchedAt).toEqual(expect.any(Number));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await models(cookie, id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refetches on demand and after the 24 h TTL", async () => {
    const { cookie, id } = await setup();
    const fetchMock = stubProvider();
    await models(cookie, id);
    await models(cookie, id, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    env.DB.sqlite.prepare("UPDATE models SET fetched_at = ?").run(Date.now() - 25 * 60 * 60 * 1000);
    stubProvider({ data: [{ id: "gpt-5" }] });
    const after = await (await models(cookie, id)).json();
    expect(after.models.map((m: { id: string }) => m.id)).toEqual(["gpt-5"]);
  });

  it("keeps the cached list and reports the error when a refresh fails", async () => {
    const { cookie, id } = await setup();
    stubProvider();
    await models(cookie, id);
    stubProvider({ error: "bad key" }, 401);
    const res = await (await models(cookie, id, true)).json();
    expect(res.models).toHaveLength(2);
    expect(res.error).toEqual({ kind: "auth", message: "The provider rejected the API key." });
  });

  it("reports an error with an empty list when nothing was ever fetched", async () => {
    const { cookie, id } = await setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("fetch failed"))),
    );
    const res = await (await models(cookie, id)).json();
    expect(res).toEqual({ models: [], fetchedAt: null, error: expect.objectContaining({ kind: "network" }) });
  });

  it("stores OpenRouter's context window, prices and capabilities", async () => {
    const { cookie, id } = await setup("openrouter");
    stubProvider({
      data: [
        {
          id: "a/b",
          name: "A B",
          context_length: 8192,
          pricing: { prompt: "0.000001", completion: "0.000002" },
          supported_parameters: ["tools"],
          architecture: { input_modalities: ["text", "image"] },
        },
      ],
    });
    await models(cookie, id);
    const res = await (await models(cookie, id)).json();
    expect(res.models).toEqual([
      {
        id: "a/b",
        label: "A B",
        contextWindow: 8192,
        supportsTools: true,
        supportsVision: true,
        pricing: { inputPerMTok: 1, outputPerMTok: 2 },
      },
    ]);
  });

  it("caches large lists in chunks and drops the cache with its connection", async () => {
    const { cookie, id } = await setup();
    stubProvider({ data: Array.from({ length: 137 }, (_, i) => ({ id: `m-${i}` })) });
    expect((await (await models(cookie, id)).json()).models).toHaveLength(137);
    await call(env, `/api/connections/${id}`, { method: "DELETE", cookie });
    expect(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM models").get()).toEqual({ n: 0 });
  });

  it("never lists another user's models (IDOR)", async () => {
    const { id } = await setup();
    stubProvider();
    const bob = (await signUp(env, "bob@example.com")).cookie;
    expect((await models(bob, id)).status).toBe(404);
  });
});

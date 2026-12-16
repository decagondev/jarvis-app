import { afterEach, describe, expect, it, vi } from "vitest";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  vi.unstubAllGlobals();
});

const KEY = "sk-proj-THISISTHESECRETPART-abcd";

async function setup() {
  env = await createTestEnv();
  const ada = await signUp(env, "ada@example.com");
  return ada.cookie;
}

async function create(cookie: string, body: Record<string, unknown> = { kind: "openai", label: "Work", apiKey: KEY }) {
  return call(env, "/api/connections", { method: "POST", cookie, json: body });
}

function rawRows() {
  return env.DB.sqlite.prepare("SELECT * FROM provider_connections").all() as Record<string, unknown>[];
}

describe("provider connections (S06)", () => {
  it("creates a connection and returns only a masked key", async () => {
    const cookie = await setup();
    const res = await create(cookie);
    expect(res.status).toBe(201);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body).toMatchObject({ kind: "openai", label: "Work", keyHint: "sk-…abcd" });
    expect(Object.keys(body).sort()).toEqual(["createdAt", "id", "keyHint", "kind", "label", "updatedAt"]);
    const [row] = rawRows();
    expect(text).not.toContain("THISISTHESECRETPART");
    expect(text).not.toContain(String(row.key_ciphertext));
    expect(text).not.toContain(String(row.key_iv));
  });

  it("stores the key encrypted, never as plaintext", async () => {
    const cookie = await setup();
    await create(cookie);
    const [row] = rawRows();
    expect(JSON.stringify(row)).not.toContain("THISISTHESECRETPART");
    expect(row.key_ciphertext).toEqual(expect.any(String));
    expect(row.key_version).toBe(1);
  });

  it("lists, renames, replaces the key and deletes, never exposing secrets", async () => {
    const cookie = await setup();
    const { id } = await (await create(cookie)).json();
    const before = rawRows()[0].key_ciphertext;

    const renamed = await call(env, `/api/connections/${id}`, { method: "PATCH", cookie, json: { label: "Home" } });
    expect(await renamed.json()).toMatchObject({ label: "Home", keyHint: "sk-…abcd" });
    expect(rawRows()[0].key_ciphertext).toBe(before);

    const rekeyed = await call(env, `/api/connections/${id}`, {
      method: "PATCH",
      cookie,
      json: { apiKey: "sk-proj-ANOTHERSECRETVALUE-wxyz" },
    });
    expect(await rekeyed.json()).toMatchObject({ keyHint: "sk-…wxyz" });
    expect(rawRows()[0].key_ciphertext).not.toBe(before);

    const listText = await (await call(env, "/api/connections", { cookie })).text();
    expect(JSON.parse(listText)).toHaveLength(1);
    expect(listText).not.toMatch(/SECRET|ciphertext|key_iv|keyIv/);

    expect((await call(env, `/api/connections/${id}`, { method: "DELETE", cookie })).status).toBe(204);
    expect(await (await call(env, "/api/connections", { cookie })).json()).toEqual([]);
  });

  it("validates input", async () => {
    const cookie = await setup();
    expect((await create(cookie, { kind: "openai", label: "", apiKey: KEY })).status).toBe(400);
    expect((await create(cookie, { kind: "openai", label: "x", apiKey: " " })).status).toBe(400);
    expect((await create(cookie, { kind: "skynet", label: "x", apiKey: KEY })).status).toBe(400);
    const { id } = await (await create(cookie)).json();
    expect((await call(env, `/api/connections/${id}`, { method: "PATCH", cookie, json: {} })).status).toBe(400);
  });

  it("never lets one user see, change, test or delete another user's connection (IDOR)", async () => {
    const adaCookie = await setup();
    const { id } = await (await create(adaCookie)).json();
    const bob = (await signUp(env, "bob@example.com")).cookie;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [] })),
    );

    expect(await (await call(env, "/api/connections", { cookie: bob })).json()).toEqual([]);
    const patch = await call(env, `/api/connections/${id}`, { method: "PATCH", cookie: bob, json: { label: "mine" } });
    expect(patch.status).toBe(404);
    expect((await call(env, `/api/connections/${id}/test`, { method: "POST", cookie: bob })).status).toBe(404);
    expect((await call(env, `/api/connections/${id}`, { method: "DELETE", cookie: bob })).status).toBe(404);
    expect(rawRows()).toHaveLength(1);
    expect(rawRows()[0].label).toBe("Work");
  });

  it("tests a connection with the decrypted key and reports ok", async () => {
    const cookie = await setup();
    const { id } = await (await create(cookie)).json();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(env, `/api/connections/${id}/test`, { method: "POST", cookie });
    expect(await res.json()).toMatchObject({ status: "ok" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
  });

  it("reports an auth error and a network error from the test call", async () => {
    const cookie = await setup();
    const { id } = await (await create(cookie)).json();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 401 })),
    );
    const auth = await (await call(env, `/api/connections/${id}/test`, { method: "POST", cookie })).text();
    expect(JSON.parse(auth).status).toBe("auth_error");
    expect(auth).not.toContain("THISISTHESECRETPART");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("fetch failed"))),
    );
    const net = await (await call(env, `/api/connections/${id}/test`, { method: "POST", cookie })).json();
    expect(net.status).toBe("network_error");
  });

  it("refuses to open a key copied onto another user's row", async () => {
    const adaCookie = await setup();
    const { id: adaId } = await (await create(adaCookie)).json();
    const bob = (await signUp(env, "bob@example.com")).cookie;
    const { id: bobId } = await (
      await create(bob, { kind: "openai", label: "Bob", apiKey: "sk-bob-key-000000001" })
    ).json();
    // Simulate a database-level swap: copy Ada's sealed key onto Bob's row.
    env.DB.sqlite
      .prepare(
        "UPDATE provider_connections SET key_ciphertext = (SELECT key_ciphertext FROM provider_connections WHERE id = ?), key_iv = (SELECT key_iv FROM provider_connections WHERE id = ?) WHERE id = ?",
      )
      .run(adaId, adaId, bobId);
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(env, `/api/connections/${bobId}/test`, { method: "POST", cookie: bob });
    expect(res.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 503 when the vault key is missing, but still lists", async () => {
    env = await createTestEnv({ VAULT_KEY: undefined });
    const cookie = (await signUp(env, "ada@example.com")).cookie;
    expect((await call(env, "/api/connections", { cookie })).status).toBe(200);
    const res = await create(cookie);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "vault_not_configured" });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { call, createTestEnv, signUp, TEST_VAULT_KEY, type TestEnv } from "../../test-utils/api";
import { sameSecret } from "./admin.routes";

let env: TestEnv;
afterEach(() => {
  env?.DB.close();
  env = undefined as unknown as TestEnv;
  vi.unstubAllGlobals();
});

const TOKEN = "t".repeat(40);
const NEXT_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
const API_KEY = "sk-rotate-0123456789abcd";
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}` });
const admin = (path: string, method = "GET", headers: Record<string, string> = bearer()) =>
  call(env, `/api/admin${path}`, { method, headers });

async function withConnections() {
  const { cookie } = await signUp(env, "ada@example.com");
  const plain = await call(env, "/api/connections", {
    method: "POST",
    cookie,
    json: { kind: "openai", label: "Work", apiKey: API_KEY },
  });
  const gateway = await call(env, "/api/connections", {
    method: "POST",
    cookie,
    json: {
      kind: "custom",
      label: "Gateway",
      baseUrl: "https://llm.example.com/v1/",
      apiKey: API_KEY,
      headers: { "X-Gateway-Token": "HEADERSECRET-123" },
    },
  });
  return { cookie, ids: [(await plain.json()).id as string, (await gateway.json()).id as string] };
}

/** Calls the connection's test endpoint and returns the headers the provider received. */
async function sentHeaders(cookie: string, id: string) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  const res = await call(env, `/api/connections/${id}/test`, { method: "POST", cookie });
  expect(await res.json()).toMatchObject({ status: "ok" });
  return new Headers(fetchMock.mock.calls[0][1]?.headers);
}

describe("vault rotation (S27)", () => {
  it("is a plain 404 unless a long rotation token is set, and needs that token", async () => {
    env = await createTestEnv();
    expect((await admin("/vault")).status).toBe(404);
    env.VAULT_ROTATE_TOKEN = "short";
    expect((await admin("/vault", "GET", bearer("short"))).status).toBe(404);
    env.VAULT_ROTATE_TOKEN = TOKEN;
    expect((await admin("/vault", "GET", {})).status).toBe(401);
    expect((await admin("/vault", "GET", bearer(`${TOKEN}x`))).status).toBe(401);
    expect((await admin("/vault/rotate", "POST", bearer("nope"))).status).toBe(401);
    // A signed-in user's session is no substitute for the token.
    const { cookie } = await signUp(env, "ada@example.com");
    expect((await call(env, "/api/admin/vault", { cookie })).status).toBe(401);
    expect((await admin("/vault")).status).toBe(200);
  });

  it("re-seals every key and header set with the next key, then works on the new key alone", async () => {
    env = await createTestEnv({ VAULT_ROTATE_TOKEN: TOKEN });
    const { cookie, ids } = await withConnections();
    expect(await (await admin("/vault")).json()).toEqual({ currentVersion: 1, nextVersion: null, counts: { "1": 3 } });
    expect((await admin("/vault/rotate", "POST")).status).toBe(409);

    env.VAULT_KEY_NEXT = NEXT_KEY;
    env.VAULT_KEY_NEXT_VERSION = "2";
    const first = await admin("/vault/rotate?limit=1", "POST");
    const firstBody = await first.json();
    expect(firstBody).toEqual({ sealVersion: 2, resealed: 1, unreadable: 0, remaining: 1 });
    expect(JSON.stringify(firstBody)).not.toContain(API_KEY);
    // Mid-rotation, rows on either key still open.
    for (const id of ids) expect((await sentHeaders(cookie, id)).get("authorization")).toBe(`Bearer ${API_KEY}`);
    expect(await (await admin("/vault/rotate", "POST")).json()).toMatchObject({ resealed: 1, remaining: 0 });
    expect(await (await admin("/vault")).json()).toEqual({ currentVersion: 1, nextVersion: 2, counts: { "2": 3 } });

    // The swap: the new key becomes VAULT_KEY and the old one is gone.
    env.VAULT_KEY = NEXT_KEY;
    env.VAULT_KEY_VERSION = "2";
    env.VAULT_KEY_NEXT = undefined;
    env.VAULT_KEY_NEXT_VERSION = undefined;
    expect((await sentHeaders(cookie, ids[0])).get("authorization")).toBe(`Bearer ${API_KEY}`);
    const gateway = await sentHeaders(cookie, ids[1]);
    expect(gateway.get("x-gateway-token")).toBe("HEADERSECRET-123");
    expect(await (await admin("/vault/rotate", "POST")).json()).toEqual({
      error: "no_next_key",
      message: expect.any(String),
    });
  });

  it("counts a secret it can't open as unreadable and leaves it alone", async () => {
    env = await createTestEnv({ VAULT_ROTATE_TOKEN: TOKEN });
    await withConnections();
    env.DB.exec("UPDATE provider_connections SET key_version = 7 WHERE kind = 'openai'");
    env.VAULT_KEY_NEXT = NEXT_KEY;
    const res = await (await admin("/vault/rotate", "POST")).json();
    expect(res).toEqual({ sealVersion: 2, resealed: 1, unreadable: 1, remaining: 1 });
    const row = await env.DB.prepare("SELECT key_version FROM provider_connections WHERE kind = 'openai'").first();
    expect(row).toEqual({ key_version: 7 });
  });

  it("refuses inconsistent rotation secrets", async () => {
    env = await createTestEnv({ VAULT_ROTATE_TOKEN: TOKEN, VAULT_KEY_NEXT: NEXT_KEY, VAULT_KEY_NEXT_VERSION: "1" });
    expect((await admin("/vault")).status).toBe(503);
    env.VAULT_KEY_NEXT = TEST_VAULT_KEY;
    expect(await (await admin("/vault")).json()).toMatchObject({ currentVersion: 1, nextVersion: 1 });
  });
});

describe("sameSecret", () => {
  it("compares whole strings", async () => {
    expect(await sameSecret("abc", "abc")).toBe(true);
    expect(await sameSecret("abc", "abd")).toBe(false);
    expect(await sameSecret("abc", "abcd")).toBe(false);
    expect(await sameSecret("", "")).toBe(true);
  });
});

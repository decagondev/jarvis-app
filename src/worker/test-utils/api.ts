import type { ExecutionContext } from "hono";
// Helpers for API tests: a migrated in-memory D1 per test, and real Better Auth sign-ups through the app.
import app from "../index";
import type { Bindings } from "../types";
import { createTestD1, type TestD1Database } from "./d1-sqlite";
import { applyMigrations } from "./migrations";

export const ORIGIN = "https://jarvis.test";
/** 32 bytes of 7s, base64: a fixed vault key for tests only. */
export const TEST_VAULT_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
export const PASSWORD = "correct-horse-battery";

export type TestEnv = Bindings & { DB: TestD1Database };

export async function createTestEnv(overrides: Partial<Bindings> = {}): Promise<TestEnv> {
  const DB = createTestD1();
  await applyMigrations(DB);
  return {
    DB,
    BETTER_AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
    BETTER_AUTH_URL: ORIGIN,
    SIGNUP_OPEN: "true",
    VAULT_KEY: TEST_VAULT_KEY,
    ...overrides,
  } as TestEnv;
}

/** All Set-Cookie headers of a response, joined as a Cookie request header. */
export function cookieHeader(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

export function call(
  env: Bindings,
  path: string,
  init: RequestInit & { cookie?: string; json?: unknown; ctx?: ExecutionContext } = {},
) {
  const { cookie, json, headers, ctx, ...rest } = init;
  return app.request(
    `${ORIGIN}${path}`,
    {
      ...rest,
      headers: {
        origin: ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    },
    env,
    ctx,
  );
}

export async function signUp(env: Bindings, email: string, name = "Test User") {
  const res = await call(env, "/api/auth/sign-up/email", { method: "POST", json: { name, email, password: PASSWORD } });
  return { res, cookie: cookieHeader(res) };
}

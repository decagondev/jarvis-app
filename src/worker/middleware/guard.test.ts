// Default deny: every API route needs a signed-in user unless it is on the public allow-list.
import { afterEach, describe, expect, it } from "vitest";
import app from "../index";
import { call, createTestEnv, signUp, type TestEnv } from "../test-utils/api";
import { isPublicPath } from "./auth";

let env: TestEnv;
afterEach(() => env?.DB.close());

const apiRoutes = app.routes.filter((r) => r.path.startsWith("/api/") && r.method !== "ALL");

describe("route guard (S04)", () => {
  it("knows which paths are public", () => {
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/api/config")).toBe(true);
    expect(isPublicPath("/api/auth/sign-in/email")).toBe(true);
    expect(isPublicPath("/api/me")).toBe(false);
    expect(isPublicPath("/api/healthz")).toBe(false);
    expect(isPublicPath("/api/authority")).toBe(false);
    // Token-guarded, and a 404 without the token (S27).
    expect(isPublicPath("/api/admin/vault")).toBe(true);
    expect(isPublicPath("/api/administrator")).toBe(false);
  });

  it("finds the app's API routes to check", () => {
    expect(apiRoutes.length).toBeGreaterThan(3);
  });

  it("rejects every non-public route with 401 when signed out", async () => {
    env = await createTestEnv();
    const unguarded: string[] = [];
    for (const r of apiRoutes.filter((r) => !isPublicPath(r.path))) {
      const path = r.path.replace(/:[^/]+/g, "x");
      const res = await call(env, path, { method: r.method, json: r.method === "GET" ? undefined : {} });
      if (res.status !== 401) unguarded.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    expect(unguarded).toEqual([]);
  });

  it("answers an unknown API path with 401 when signed out and JSON 404 when signed in", async () => {
    env = await createTestEnv();
    expect((await call(env, "/api/nope")).status).toBe(401);
    const { cookie } = await signUp(env, "ada@example.com");
    const res = await call(env, "/api/nope", { cookie });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

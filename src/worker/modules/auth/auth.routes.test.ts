import { afterEach, describe, expect, it } from "vitest";
import { call, cookieHeader, createTestEnv, PASSWORD, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => env?.DB.close());

describe("accounts (S04)", () => {
  it("signs up, then knows who you are through the session cookie", async () => {
    env = await createTestEnv();
    const { res, cookie } = await signUp(env, "ada@example.com", "Ada");
    expect(res.status).toBe(200);
    const me = await call(env, "/api/me", { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { email: "ada@example.com", name: "Ada" } });
  });

  it("sets the session cookie HttpOnly, Secure and SameSite=Lax", async () => {
    env = await createTestEnv();
    const { res } = await signUp(env, "ada@example.com");
    const session = res.headers.getSetCookie().find((c) => /session_token=/.test(c));
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/Secure/i);
    expect(session).toMatch(/SameSite=Lax/i);
  });

  it("signs in with the right password and refuses the wrong one", async () => {
    env = await createTestEnv();
    await signUp(env, "ada@example.com");
    const bad = await call(env, "/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "ada@example.com", password: "nope-nope-nope" },
    });
    expect(bad.status).toBe(401);
    const good = await call(env, "/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "ada@example.com", password: PASSWORD },
    });
    expect(good.status).toBe(200);
    expect((await call(env, "/api/me", { cookie: cookieHeader(good) })).status).toBe(200);
  });

  it("signs out, after which the old cookie no longer works", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const out = await call(env, "/api/auth/sign-out", { method: "POST", cookie, json: {} });
    expect(out.status).toBe(200);
    expect((await call(env, "/api/me", { cookie })).status).toBe(401);
  });

  it("closes public sign-up when SIGNUP_OPEN is false, but existing users can still sign in", async () => {
    env = await createTestEnv();
    await signUp(env, "ada@example.com");
    const closed = { ...env, SIGNUP_OPEN: "false" };
    const { res } = await signUp(closed, "eve@example.com");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "SIGNUP_CLOSED" });
    const signIn = await call(closed, "/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "ada@example.com", password: PASSWORD },
    });
    expect(signIn.status).toBe(200);
  });

  it("tells the client whether sign-up is open, without signing in", async () => {
    env = await createTestEnv({ SIGNUP_OPEN: "false" });
    const res = await call(env, "/api/config");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ signupOpen: false });
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => env?.DB.close());

describe("user settings (S04)", () => {
  it("returns defaults for a new user and saves changes", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    expect(await (await call(env, "/api/settings", { cookie })).json()).toEqual({ theme: "system" });
    const put = await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "dark" } });
    expect(put.status).toBe(200);
    expect(await (await call(env, "/api/settings", { cookie })).json()).toEqual({ theme: "dark" });
  });

  it("never shows one user's settings to another (ownership)", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const bob = await signUp(env, "bob@example.com");
    await call(env, "/api/settings", { method: "PUT", cookie: ada.cookie, json: { theme: "dark" } });
    await call(env, "/api/settings", { method: "PUT", cookie: bob.cookie, json: { theme: "light" } });
    expect(await (await call(env, "/api/settings", { cookie: ada.cookie })).json()).toEqual({ theme: "dark" });
    expect(await (await call(env, "/api/settings", { cookie: bob.cookie })).json()).toEqual({ theme: "light" });
  });

  it("rejects invalid settings with 400", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const res = await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "neon" } });
    expect(res.status).toBe(400);
  });
});

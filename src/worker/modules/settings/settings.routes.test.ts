import { afterEach, describe, expect, it } from "vitest";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";

let env: TestEnv;
afterEach(() => env?.DB.close());

const DEFAULTS = {
  theme: "system",
  defaultConnectionId: null,
  defaultModelId: null,
  voiceAutoSend: true,
  sttEngine: "browser",
  sttConnectionId: null,
  sttModel: null,
  sttLanguage: null,
  ttsAutoSpeak: "after-voice",
  ttsVoice: null,
  ttsRate: 1,
  ttsPitch: 1,
  ttsEngine: "browser",
  ttsConnectionId: null,
  ttsModel: null,
  voiceSilenceMs: 900,
  vadEngine: "auto",
  bargeIn: false,
  wakeWord: false,
  wakeSensitivity: 0.5,
  assistantId: null,
};

async function addConnection(cookie: string) {
  const res = await call(env, "/api/connections", {
    method: "POST",
    cookie,
    json: { kind: "openai", label: "Work", apiKey: "sk-test-0123456789abcd" },
  });
  return (await res.json()).id as string;
}

describe("user settings (S04, S08)", () => {
  it("returns defaults for a new user and saves changes", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    expect(await (await call(env, "/api/settings", { cookie })).json()).toEqual(DEFAULTS);
    const put = await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "dark" } });
    expect(put.status).toBe(200);
    expect(await (await call(env, "/api/settings", { cookie })).json()).toEqual({ ...DEFAULTS, theme: "dark" });
  });

  it("saves voice auto-send as a boolean, keeping the other settings (S13)", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "dark" } });
    const put = await call(env, "/api/settings", { method: "PUT", cookie, json: { voiceAutoSend: false } });
    expect(await put.json()).toEqual({ ...DEFAULTS, theme: "dark", voiceAutoSend: false });
    expect((await call(env, "/api/settings", { method: "PUT", cookie, json: { voiceAutoSend: "no" } })).status).toBe(
      400,
    );
  });

  it("saves spoken-reply settings within their ranges (S15)", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const put = (json: unknown) => call(env, "/api/settings", { method: "PUT", cookie, json });
    const ok = await put({
      ttsAutoSpeak: "always",
      ttsVoice: "Google UK English Female",
      ttsRate: 1.25,
      ttsPitch: 0.8,
    });
    expect(await ok.json()).toMatchObject({
      ttsAutoSpeak: "always",
      ttsVoice: "Google UK English Female",
      ttsRate: 1.25,
      ttsPitch: 0.8,
    });
    for (const bad of [{ ttsAutoSpeak: "sometimes" }, { ttsRate: 3 }, { ttsRate: 0.1 }, { ttsPitch: -1 }]) {
      expect((await put(bad)).status).toBe(400);
    }
  });

  it("never shows one user's settings to another (ownership)", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const bob = await signUp(env, "bob@example.com");
    await call(env, "/api/settings", { method: "PUT", cookie: ada.cookie, json: { theme: "dark" } });
    await call(env, "/api/settings", { method: "PUT", cookie: bob.cookie, json: { theme: "light" } });
    expect((await (await call(env, "/api/settings", { cookie: ada.cookie })).json()).theme).toBe("dark");
    expect((await (await call(env, "/api/settings", { cookie: bob.cookie })).json()).theme).toBe("light");
  });

  it("rejects invalid settings with 400", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    expect((await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "neon" } })).status).toBe(400);
    expect((await call(env, "/api/settings", { method: "PUT", cookie, json: {} })).status).toBe(400);
  });

  it("saves a default connection and model, keeping the other settings", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    await call(env, "/api/settings", { method: "PUT", cookie, json: { theme: "dark" } });
    const id = await addConnection(cookie);
    const res = await call(env, "/api/settings", {
      method: "PUT",
      cookie,
      json: { defaultConnectionId: id, defaultModelId: "gpt-4.1-mini" },
    });
    expect(await res.json()).toEqual({
      ...DEFAULTS,
      theme: "dark",
      defaultConnectionId: id,
      defaultModelId: "gpt-4.1-mini",
    });
  });

  it("refuses another user's connection as the default (IDOR)", async () => {
    env = await createTestEnv();
    const ada = await signUp(env, "ada@example.com");
    const adaConn = await addConnection(ada.cookie);
    const bob = await signUp(env, "bob@example.com");
    const res = await call(env, "/api/settings", {
      method: "PUT",
      cookie: bob.cookie,
      json: { defaultConnectionId: adaConn, defaultModelId: "x" },
    });
    expect(res.status).toBe(400);
    expect((await (await call(env, "/api/settings", { cookie: bob.cookie })).json()).defaultConnectionId).toBeNull();
  });

  it("clears the default when its connection is deleted, and clearing the connection clears the model", async () => {
    env = await createTestEnv();
    const { cookie } = await signUp(env, "ada@example.com");
    const id = await addConnection(cookie);
    await call(env, "/api/settings", { method: "PUT", cookie, json: { defaultConnectionId: id, defaultModelId: "m" } });
    await call(env, `/api/connections/${id}`, { method: "DELETE", cookie });
    expect(await (await call(env, "/api/settings", { cookie })).json()).toMatchObject({
      defaultConnectionId: null,
      defaultModelId: null,
    });

    const id2 = await addConnection(cookie);
    await call(env, "/api/settings", {
      method: "PUT",
      cookie,
      json: { defaultConnectionId: id2, defaultModelId: "m" },
    });
    await call(env, "/api/settings", { method: "PUT", cookie, json: { defaultConnectionId: null } });
    expect(await (await call(env, "/api/settings", { cookie })).json()).toMatchObject({
      defaultConnectionId: null,
      defaultModelId: null,
    });
  });
});

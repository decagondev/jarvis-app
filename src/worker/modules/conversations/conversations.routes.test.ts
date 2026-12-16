import { drizzle } from "drizzle-orm/d1";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../db/schema";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { conversationsRepo } from "./conversations.repo";

let env: TestEnv;
afterEach(() => env?.DB.close());

async function seed() {
  env = await createTestEnv();
  const user = async (email: string) => {
    const { res, cookie } = await signUp(env, email);
    return { cookie, userId: (await res.json()).user.id as string };
  };
  const ada = await user("ada@example.com");
  const bob = await user("bob@example.com");
  const repo = conversationsRepo(drizzle(env.DB as never, { schema }));
  const a1 = await repo.create(ada.userId, "Planning a trip");
  await repo.addMessage({ conversationId: a1.id, role: "user", content: "Where should I go in May?" });
  await repo.addMessage({ conversationId: a1.id, role: "assistant", content: "Try Lisbon_100% sunny" });
  const a2 = await repo.create(ada.userId, "Recipes");
  await repo.addMessage({ conversationId: a2.id, role: "user", content: "Pancakes please" });
  const b1 = await repo.create(bob.userId, "Bob's secrets");
  return { ada, bob, a1, a2, b1, repo };
}

describe("/api/conversations (S11)", () => {
  it("lists only the caller's conversations, newest first", async () => {
    const { ada, a1, a2, repo } = await seed();
    await repo.touch(a1.id, new Date(Date.now() + 10_000));
    const list = await (await call(env, "/api/conversations", { cookie: ada.cookie })).json();
    expect(list.map((c: { id: string }) => c.id)).toEqual([a1.id, a2.id]);
  });

  it("searches titles and message text, treating % and _ literally", async () => {
    const { ada, a1, a2 } = await seed();
    const search = async (q: string) =>
      (await (await call(env, `/api/conversations?q=${encodeURIComponent(q)}`, { cookie: ada.cookie })).json()).map(
        (c: { id: string }) => c.id,
      );
    expect(await search("recipes")).toEqual([a2.id]);
    expect(await search("lisbon")).toEqual([a1.id]);
    expect(await search("100%")).toEqual([a1.id]);
    expect(await search("%")).toEqual([a1.id]);
    expect(await search("_")).toEqual([a1.id]);
    expect(await search("secrets")).toEqual([]);
  });

  it("returns a conversation with its messages in order", async () => {
    const { ada, a1 } = await seed();
    const res = await call(env, `/api/conversations/${a1.id}`, { cookie: ada.cookie });
    expect(res.status).toBe(200);
    const detail = await res.json();
    expect(detail).toMatchObject({ id: a1.id, title: "Planning a trip" });
    expect(detail.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
  });

  it("renames and validates the title", async () => {
    const { ada, a1 } = await seed();
    const ok = await call(env, `/api/conversations/${a1.id}`, {
      method: "PATCH",
      cookie: ada.cookie,
      json: { title: "  Lisbon in May " },
    });
    expect((await ok.json()).title).toBe("Lisbon in May");
    for (const title of ["", "   ", "x".repeat(121)]) {
      const bad = await call(env, `/api/conversations/${a1.id}`, {
        method: "PATCH",
        cookie: ada.cookie,
        json: { title },
      });
      expect(bad.status).toBe(400);
    }
  });

  it("deletes a conversation and its messages", async () => {
    const { ada, a1, repo } = await seed();
    expect((await call(env, `/api/conversations/${a1.id}`, { method: "DELETE", cookie: ada.cookie })).status).toBe(204);
    expect((await call(env, `/api/conversations/${a1.id}`, { cookie: ada.cookie })).status).toBe(404);
    expect(await repo.messages(a1.id)).toEqual([]);
  });

  it("never reads, renames or deletes another user's conversation (IDOR)", async () => {
    const { bob, a1, repo, ada } = await seed();
    expect((await call(env, `/api/conversations/${a1.id}`, { cookie: bob.cookie })).status).toBe(404);
    const rename = await call(env, `/api/conversations/${a1.id}`, {
      method: "PATCH",
      cookie: bob.cookie,
      json: { title: "pwned" },
    });
    expect(rename.status).toBe(404);
    expect((await call(env, `/api/conversations/${a1.id}`, { method: "DELETE", cookie: bob.cookie })).status).toBe(404);
    expect((await repo.get(ada.userId, a1.id))?.title).toBe("Planning a trip");
    expect(await repo.messages(a1.id)).toHaveLength(2);
  });

  it("requires a session", async () => {
    env = await createTestEnv();
    expect((await call(env, "/api/conversations")).status).toBe(401);
  });

  describe("browser-direct turns (S12)", () => {
    const turn = (cookie: string, json: unknown) =>
      call(env, "/api/conversations/turns", { method: "POST", cookie, json });
    const save = (cookie: string, id: string, json: unknown) =>
      call(env, `/api/conversations/${id}/messages`, { method: "POST", cookie, json });
    const REPLY = {
      content: "Porto",
      partial: false,
      providerKind: "ollama",
      modelId: "llama3",
      ttftMs: 40,
      latencyMs: 300,
    };

    it("saves the tools a browser-direct reply used, within bounds (S23)", async () => {
      const { ada } = await seed();
      const id = (await (await turn(ada.cookie, { content: "Timer" })).json()).conversation.id;
      const run = {
        id: "t1",
        name: "set_timer",
        runs: "client",
        ok: true,
        args: { seconds: 60 },
        summary: "Timer set for 1 min",
      };
      const saved = await save(ada.cookie, id, { ...REPLY, content: "", tools: [run] });
      expect(saved.status).toBe(201);
      expect(await saved.json()).toMatchObject({ content: "", tools: [run] });
      for (const bad of [
        { ...REPLY, content: "" },
        { ...REPLY, tools: [{ ...run, summary: "x".repeat(201) }] },
        { ...REPLY, tools: Array.from({ length: 33 }, (_, i) => ({ ...run, id: `t${i}` })) },
        { ...REPLY, tools: [{ ...run, runs: "kernel" }] },
      ]) {
        expect((await save(ada.cookie, id, bad)).status).toBe(400);
      }
    });

    it("creates a conversation, records the message, and returns the stored history", async () => {
      const { ada } = await seed();
      const res = await turn(ada.cookie, { content: "Where next?" });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.conversation.title).toBe("Where next?");
      expect(body.history).toEqual([{ role: "user", content: "Where next?" }]);

      const saved = await save(ada.cookie, body.conversation.id, REPLY);
      expect(saved.status).toBe(201);
      expect(await saved.json()).toMatchObject({
        role: "assistant",
        content: "Porto",
        modelId: "llama3",
        partial: false,
      });

      const next = await (
        await turn(ada.cookie, { conversationId: body.conversation.id, content: "And after?" })
      ).json();
      expect(next.history).toEqual([
        { role: "user", content: "Where next?" },
        { role: "assistant", content: "Porto" },
        { role: "user", content: "And after?" },
      ]);
    });

    it("regenerate drops the last reply", async () => {
      const { ada, a1 } = await seed();
      const body = await (await turn(ada.cookie, { conversationId: a1.id, regenerate: true })).json();
      expect(body.history).toEqual([{ role: "user", content: "Where should I go in May?" }]);
    });

    it("saves a stopped reply as partial and validates replies", async () => {
      const { ada, a1, repo } = await seed();
      expect((await save(ada.cookie, a1.id, { ...REPLY, partial: true })).status).toBe(201);
      expect((await repo.messages(a1.id)).at(-1)).toMatchObject({ content: "Porto", partial: true });
      for (const json of [{}, { content: "", partial: false }, { content: "x" }, { ...REPLY, ttftMs: -1 }]) {
        expect((await save(ada.cookie, a1.id, json)).status).toBe(400);
      }
    });

    it("never adds to another user's conversation (IDOR)", async () => {
      const { bob, a1, repo } = await seed();
      expect((await turn(bob.cookie, { conversationId: a1.id, content: "leak?" })).status).toBe(404);
      expect((await turn(bob.cookie, { conversationId: a1.id, regenerate: true })).status).toBe(404);
      expect((await save(bob.cookie, a1.id, REPLY)).status).toBe(404);
      expect(await repo.messages(a1.id)).toHaveLength(2);
    });
  });

  describe("an interrupted reply keeps what was spoken (S20)", () => {
    const trim = (cookie: string, id: string, json: unknown) =>
      call(env, `/api/conversations/${id}/last-reply`, { method: "PATCH", cookie, json });

    it("shortens the last reply to what was said and marks it partial", async () => {
      const { ada, a1, repo } = await seed();
      const res = await trim(ada.cookie, a1.id, { content: "Try Lisbon" });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ role: "assistant", content: "Try Lisbon", partial: true });
      expect((await repo.messages(a1.id)).at(-1)).toMatchObject({ content: "Try Lisbon", partial: true });
      // The next turn sends the shortened reply as history.
      const detail = await (await call(env, `/api/conversations/${a1.id}`, { cookie: ada.cookie })).json();
      expect(detail.messages.at(-1)).toMatchObject({ content: "Try Lisbon", partial: true });
    });

    it("only ever shortens: text that isn't the start of the reply is refused", async () => {
      const { ada, a1, repo } = await seed();
      for (const content of ["Try Lisbon_100% sunny and warm", "Go to Rome", "try lisbon", " Try"]) {
        const res = await trim(ada.cookie, a1.id, { content });
        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ error: "not_a_prefix" });
      }
      expect((await repo.messages(a1.id)).at(-1)).toMatchObject({ content: "Try Lisbon_100% sunny", partial: false });
    });

    it("says the reply isn't saved yet while the last message is still the user's, so the page tries again", async () => {
      const { ada, a2 } = await seed();
      const res = await trim(ada.cookie, a2.id, { content: "Pancakes" });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: "no_reply" });
    });

    it("never touches another user's conversation (IDOR), and validates the text", async () => {
      const { ada, bob, a1, repo } = await seed();
      expect((await trim(bob.cookie, a1.id, { content: "Try" })).status).toBe(404);
      expect((await repo.messages(a1.id)).at(-1)).toMatchObject({ content: "Try Lisbon_100% sunny", partial: false });
      expect(
        (await call(env, `/api/conversations/${a1.id}/last-reply`, { method: "PATCH", json: { content: "Try" } }))
          .status,
      ).toBe(401);
      for (const json of [{}, { content: "" }, { content: "   " }, { content: 5 }]) {
        expect((await trim(ada.cookie, a1.id, json)).status).toBe(400);
      }
    });
  });
});

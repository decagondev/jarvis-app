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
});

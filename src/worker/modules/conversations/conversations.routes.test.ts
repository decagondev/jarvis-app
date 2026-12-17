import { drizzle } from "drizzle-orm/d1";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../db/schema";
import { call, createTestEnv, signUp, type TestEnv } from "../../test-utils/api";
import { assistantsRepo } from "../assistants/assistants.repo";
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

describe("the conversation library (S45)", () => {
  const patch = (cookie: string, id: string, json: unknown) =>
    call(env, `/api/conversations/${id}`, { method: "PATCH", cookie, json });
  const ids = async (cookie: string, q = "") =>
    (await (await call(env, `/api/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`, { cookie })).json()).map(
      (c: { id: string }) => c.id,
    );

  it("pins to the top, most recently pinned first, and unpins, without counting as use", async () => {
    const { ada, a1, a2, repo } = await seed();
    const a3 = await repo.create(ada.userId, "Third");
    await repo.touch(a3.id, new Date(Date.now() + 30_000));
    await repo.touch(a2.id, new Date(Date.now() + 20_000));
    await repo.touch(a1.id, new Date(Date.now() + 10_000));
    expect(await ids(ada.cookie)).toEqual([a3.id, a2.id, a1.id]);

    const pinned = await patch(ada.cookie, a1.id, { pinned: true });
    expect(pinned.status).toBe(200);
    const body = await pinned.json();
    expect(body).toMatchObject({ id: a1.id, pinned: true, title: "Planning a trip" });
    expect(await ids(ada.cookie)).toEqual([a1.id, a3.id, a2.id]);
    // The newest pin goes on top, even above a conversation used more recently.
    await patch(ada.cookie, a1.id, { pinned: false });
    await patch(ada.cookie, a2.id, { pinned: true });
    await new Promise((r) => setTimeout(r, 5));
    await patch(ada.cookie, a1.id, { pinned: true });
    expect(await ids(ada.cookie)).toEqual([a1.id, a2.id, a3.id]);
    const list = await (await call(env, "/api/conversations", { cookie: ada.cookie })).json();
    expect(list.map((c: { pinned: boolean }) => c.pinned)).toEqual([true, true, false]);

    expect((await (await patch(ada.cookie, a2.id, { pinned: false })).json()).pinned).toBe(false);
    expect(await ids(ada.cookie)).toEqual([a1.id, a3.id, a2.id]);
  });

  it("keeps the recent order when pinning: pinning doesn't touch updatedAt", async () => {
    const { ada, a1 } = await seed();
    const before = (await (await call(env, `/api/conversations/${a1.id}`, { cookie: ada.cookie })).json()).updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    const after = (await (await patch(ada.cookie, a1.id, { pinned: true })).json()).updatedAt;
    expect(after).toBe(before);
    const renamed = await (await patch(ada.cookie, a1.id, { title: "New name", pinned: false })).json();
    expect(renamed).toMatchObject({ title: "New name", pinned: false });
    expect(renamed.updatedAt).toBeGreaterThan(before);
  });

  it("refuses an empty change and never pins another user's conversation (IDOR)", async () => {
    const { ada, bob, b1 } = await seed();
    expect((await patch(ada.cookie, b1.id, {})).status).toBe(400);
    expect((await patch(ada.cookie, b1.id, { pinned: "yes" })).status).toBe(400);
    expect((await patch(ada.cookie, b1.id, { pinned: true })).status).toBe(404);
    const bobs = await (await call(env, "/api/conversations", { cookie: bob.cookie })).json();
    expect(bobs[0]).toMatchObject({ id: b1.id, pinned: false });
  });

  it("returns the first matching message with a snippet, and none for a title-only match", async () => {
    const { ada, a1, a2, repo } = await seed();
    await repo.addMessage({ conversationId: a1.id, role: "user", content: "Is LISBON busy in May too?" });
    const res = await (await call(env, "/api/conversations?q=lisbon", { cookie: ada.cookie })).json();
    expect(res).toHaveLength(1);
    const first = (await repo.messages(a1.id)).find((m) => m.content.startsWith("Try"));
    expect(res[0].match).toEqual({ messageId: first?.id, snippet: "Try Lisbon_100% sunny", start: 4, length: 6 });

    const titleOnly = await (await call(env, "/api/conversations?q=recipes", { cookie: ada.cookie })).json();
    expect(titleOnly.map((c: { id: string }) => c.id)).toEqual([a2.id]);
    expect(titleOnly[0]).not.toHaveProperty("match");
    const plainList = await (await call(env, "/api/conversations", { cookie: ada.cookie })).json();
    expect(plainList.some((c: object) => "match" in c)).toBe(false);
  });

  it("never matches system or tool messages, nor another user's messages", async () => {
    const { ada, bob, b1, repo } = await seed();
    await repo.addMessage({ conversationId: b1.id, role: "user", content: "zebra secrets" });
    const a3 = await repo.create(ada.userId, "Quiet");
    await repo.addMessage({ conversationId: a3.id, role: "user", content: "hello" });
    await repo.addMessage({ conversationId: a3.id, role: "tool" as never, content: "zebra tool output" });
    await repo.addMessage({ conversationId: a3.id, role: "user", content: "a zebra appears" });
    const res = await (await call(env, "/api/conversations?q=zebra", { cookie: ada.cookie })).json();
    expect(res.map((c: { id: string }) => c.id)).toEqual([a3.id]);
    expect(res[0].match.snippet).toBe("a zebra appears");
    expect(await ids(bob.cookie, "zebra")).toEqual([b1.id]);
  });

  it("exports Markdown and JSON as downloads, only for the owner", async () => {
    const { ada, bob, a1 } = await seed();
    await patch(ada.cookie, a1.id, { title: "Lisbon: in May!" });
    const md = await call(env, `/api/conversations/${a1.id}/export`, { cookie: ada.cookie });
    expect(md.status).toBe(200);
    expect(md.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(md.headers.get("content-disposition")).toBe('attachment; filename="lisbon-in-may.md"');
    expect(md.headers.get("cache-control")).toBe("private, no-store");
    expect(md.headers.get("x-content-type-options")).toBe("nosniff");
    const text = await md.text();
    expect(text.startsWith("# Lisbon: in May!\n")).toBe(true);
    expect(text).toContain("Where should I go in May?");
    expect(text).toContain("## Jarvis · ");

    const json = await call(env, `/api/conversations/${a1.id}/export?format=json`, { cookie: ada.cookie });
    expect(json.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(json.headers.get("content-disposition")).toBe('attachment; filename="lisbon-in-may.json"');
    const data = await json.json();
    expect(data.messages.map((m: { content: string }) => m.content)).toEqual([
      "Where should I go in May?",
      "Try Lisbon_100% sunny",
    ]);

    expect((await call(env, `/api/conversations/${a1.id}/export?format=pdf`, { cookie: ada.cookie })).status).toBe(400);
    expect((await call(env, `/api/conversations/${a1.id}/export`, { cookie: bob.cookie })).status).toBe(404);
    expect((await call(env, `/api/conversations/${a1.id}/export`)).status).toBe(401);
  });

  it("names the assistant in the Markdown export", async () => {
    const { ada, repo } = await seed();
    const db = drizzle(env.DB as never, { schema });
    const assistant = await assistantsRepo(db).create(ada.userId, { name: "Ada Bot", systemPrompt: "Be brief." });
    const conv = await repo.create(ada.userId, "Named", assistant.id);
    await repo.addMessage({ conversationId: conv.id, role: "assistant", content: "Hello" });
    const text = await (await call(env, `/api/conversations/${conv.id}/export`, { cookie: ada.cookie })).text();
    expect(text).toContain(`## ${assistant.name} · `);
  });
});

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

    it("titles the conversation from the first saved reply, unless it was renamed (S45)", async () => {
      const { ada } = await seed();
      const title = async (id: string) =>
        (await (await call(env, `/api/conversations/${id}`, { cookie: ada.cookie })).json()).title;
      const a = (await (await turn(ada.cookie, { content: "hi" })).json()).conversation.id;
      await save(ada.cookie, a, { ...REPLY, content: "## Saying hello\n\nHi!" });
      expect(await title(a)).toBe("Saying hello");
      await turn(ada.cookie, { conversationId: a, content: "Tell me about whales" });
      await save(ada.cookie, a, REPLY);
      expect(await title(a)).toBe("Saying hello");

      const b = (await (await turn(ada.cookie, { content: "hi" })).json()).conversation.id;
      await call(env, `/api/conversations/${b}`, { method: "PATCH", cookie: ada.cookie, json: { title: "Kept" } });
      await save(ada.cookie, b, { ...REPLY, content: "## Saying hello" });
      expect(await title(b)).toBe("Kept");

      // A reply with no text (only tools) leaves the first-message title.
      const c = (await (await turn(ada.cookie, { content: "hi" })).json()).conversation.id;
      const run = { id: "t1", name: "set_timer", runs: "client", ok: true, args: null, summary: "Set" };
      await save(ada.cookie, c, { ...REPLY, content: "", tools: [run] });
      expect(await title(c)).toBe("hi");
    });

    it("keeps versions on browser-direct turns and switches between them (S46)", async () => {
      const { ada, bob } = await seed();
      const id = (await (await turn(ada.cookie, { content: "Where next?" })).json()).conversation.id;
      await save(ada.cookie, id, REPLY);
      const again = await (await turn(ada.cookie, { conversationId: id, regenerate: true })).json();
      expect(again.history).toEqual([{ role: "user", content: "Where next?" }]);
      await save(ada.cookie, id, { ...REPLY, content: "Faro", modelId: "qwen3", action: "regenerate" });
      const detail = async () => (await call(env, `/api/conversations/${id}`, { cookie: ada.cookie })).json();
      const d = await detail();
      expect(d.messages.map((m: { content: string }) => m.content)).toEqual(["Where next?", "Faro"]);
      const [porto, faro] = d.messages[1].versions;
      expect([porto.content, porto.modelId, faro.content, faro.modelId]).toEqual(["Porto", "llama3", "Faro", "qwen3"]);

      const put = (cookie: string, messageId: string) =>
        call(env, `/api/conversations/${id}/messages/${messageId}/active`, { method: "PUT", cookie });
      const shown = await put(ada.cookie, porto.id);
      expect(shown.status).toBe(200);
      expect((await shown.json()).content).toBe("Porto");
      const after = await detail();
      expect(after.messages.map((m: { content: string }) => m.content)).toEqual(["Where next?", "Porto"]);
      expect(after.messages[1].versions.map((v: { id: string }) => v.id)).toEqual([porto.id, faro.id]);
      // The next turn follows the version on screen.
      const next = await (await turn(ada.cookie, { conversationId: id, content: "And after?" })).json();
      expect(next.history.map((m: { content: string }) => m.content)).toEqual(["Where next?", "Porto", "And after?"]);

      // Owner only, replies only, and only in that conversation.
      expect((await put(bob.cookie, faro.id)).status).toBe(404);
      expect((await put(ada.cookie, after.messages[0].id)).status).toBe(404);
      expect((await put(ada.cookie, "nope")).status).toBe(404);
      const other = (await (await turn(ada.cookie, { content: "Elsewhere" })).json()).conversation.id;
      expect(
        (
          await call(env, `/api/conversations/${other}/messages/${faro.id}/active`, {
            method: "PUT",
            cookie: ada.cookie,
          })
        ).status,
      ).toBe(404);
      expect((await detail()).messages[1].content).toBe("Porto");
      // And back again: only one version is ever on screen.
      expect((await put(ada.cookie, faro.id)).status).toBe(200);
      expect((await detail()).messages.map((m: { content: string }) => m.content)).toEqual([
        "Where next?",
        "Faro",
        "And after?",
      ]);
      await put(ada.cookie, porto.id);

      // A later reply gets versions of its own, and usage says each was a regeneration.
      await save(ada.cookie, id, REPLY);
      await turn(ada.cookie, { conversationId: id, regenerate: true });
      await save(ada.cookie, id, { ...REPLY, content: "Braga", action: "regenerate" });
      const last = (await detail()).messages.at(-1);
      expect(last.versions.map((v: { content: string }) => v.content)).toEqual(["Porto", "Braga"]);
      const csv = (await (await call(env, "/api/usage/export?days=7", { cookie: ada.cookie })).text()).trimEnd();
      expect(csv.split("\r\n").filter((r) => r.endsWith(",regenerate"))).toHaveLength(2);
      expect((await save(ada.cookie, id, { ...REPLY, action: "rewrite" })).status).toBe(400);
    });

    it("searches only the versions on screen (S46)", async () => {
      const { ada } = await seed();
      const id = (await (await turn(ada.cookie, { content: "Pick a city" })).json()).conversation.id;
      await save(ada.cookie, id, { ...REPLY, content: "Zanzibar" });
      await turn(ada.cookie, { conversationId: id, regenerate: true });
      await save(ada.cookie, id, { ...REPLY, content: "Quito" });
      const found = async (q: string) =>
        (await (await call(env, `/api/conversations?q=${q}`, { cookie: ada.cookie })).json()).length;
      expect(await found("quito")).toBe(1);
      expect(await found("zanzibar")).toBe(0);
      // The snippet comes from the version on screen, not an older one that also matches.
      await turn(ada.cookie, { conversationId: id, content: "Another?" });
      await save(ada.cookie, id, { ...REPLY, content: "Old Lima" });
      await turn(ada.cookie, { conversationId: id, regenerate: true });
      await save(ada.cookie, id, { ...REPLY, content: "New Lima" });
      const hit = (await (await call(env, "/api/conversations?q=lima", { cookie: ada.cookie })).json())[0];
      expect(hit.match.snippet).toBe("New Lima");
    });

    it("never turns a second saved reply into a version, nor retitles on a regenerated first reply (S46)", async () => {
      const { ada } = await seed();
      const id = (await (await turn(ada.cookie, { content: "hi" })).json()).conversation.id;
      await save(ada.cookie, id, { ...REPLY, content: "## Saying hello" });
      await save(ada.cookie, id, { ...REPLY, content: "Saved twice" });
      const d = await (await call(env, `/api/conversations/${id}`, { cookie: ada.cookie })).json();
      expect(d.messages.some((m: { versions?: unknown }) => m.versions)).toBe(false);
      const other = (await (await turn(ada.cookie, { content: "hey" })).json()).conversation.id;
      await save(ada.cookie, other, { ...REPLY, content: "## Saying hello" });
      await turn(ada.cookie, { conversationId: other, regenerate: true });
      await save(ada.cookie, other, { ...REPLY, content: "## Another heading", action: "regenerate" });
      const after = await (await call(env, `/api/conversations/${other}`, { cookie: ada.cookie })).json();
      expect(after.title).toBe("Saying hello");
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

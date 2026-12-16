import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { MemoryLimitError } from "../../../shared/ports/memory";
import { memoryContentSchema, memoryScopeQuery } from "../../../shared/validators/memories";
import type { AuthedEnv } from "../../types";
import { assistantsRepo } from "../assistants/assistants.repo";
import { activeAssistant, readSettings } from "../assistants/assistants.service";
import { memoriesRepo, memoryStore, scopeOf } from "./memories.repo";

const notFound = { error: "not_found" as const, message: "That memory no longer exists." };

/** The store for a named assistant the caller owns (or the active one); null when the assistant isn't theirs. */
async function storeFor(c: Context<AuthedEnv>, assistantId: string | undefined) {
  const db = c.get("db");
  const userId = c.get("user").id;
  const assistant = assistantId
    ? await assistantsRepo(db).get(userId, assistantId)
    : await activeAssistant(db, userId, await readSettings(db, userId));
  return assistant ? memoryStore(db, userId, scopeOf(assistant)) : null;
}

const noAssistant = { error: "not_found" as const, message: "That assistant no longer exists." };

/**
 * Long-term memory (S24). `/` and `/:id` manage every memory of the caller (Settings → Memory). `/scope` is the
 * memory store a browser-direct turn's tools use: the scope comes from the caller's own assistant, never the request.
 */
export const memoriesRoutes = new Hono<AuthedEnv>()
  .get("/", async (c) => c.json({ memories: await memoriesRepo(c.get("db"), c.get("user").id).all() }, 200))
  .delete("/", async (c) => c.json({ deleted: await memoriesRepo(c.get("db"), c.get("user").id).clear() }, 200))
  .get(
    "/scope",
    zValidator(
      "query",
      memoryScopeQuery.extend({
        q: z.string().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(20).optional(),
      }),
    ),
    async (c) => {
      const { assistantId, q, limit } = c.req.valid("query");
      const store = await storeFor(c, assistantId);
      if (!store) return c.json(noAssistant, 404);
      return c.json({ memories: q ? await store.search(q, limit ?? 8) : await store.list() }, 200);
    },
  )
  .post("/scope", zValidator("query", memoryScopeQuery), zValidator("json", memoryContentSchema), async (c) => {
    const store = await storeFor(c, c.req.valid("query").assistantId);
    if (!store) return c.json(noAssistant, 404);
    try {
      return c.json(await store.add(c.req.valid("json").content), 201);
    } catch (err) {
      if (err instanceof MemoryLimitError) return c.json({ error: "memory_full" as const, message: err.message }, 409);
      throw err;
    }
  })
  .delete("/scope/:id", zValidator("query", memoryScopeQuery), async (c) => {
    const store = await storeFor(c, c.req.valid("query").assistantId);
    if (!store) return c.json(noAssistant, 404);
    return (await store.remove(c.req.param("id"))) ? c.body(null, 204) : c.json(notFound, 404);
  })
  .patch("/:id", zValidator("json", memoryContentSchema), async (c) => {
    const row = await memoriesRepo(c.get("db"), c.get("user").id).update(
      c.req.param("id"),
      c.req.valid("json").content,
    );
    return row ? c.json(row, 200) : c.json(notFound, 404);
  })
  .delete("/:id", async (c) =>
    (await memoriesRepo(c.get("db"), c.get("user").id).remove(c.req.param("id")))
      ? c.body(null, 204)
      : c.json(notFound, 404),
  );

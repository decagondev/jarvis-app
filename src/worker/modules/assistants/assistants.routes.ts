import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  assistantCreateSchema,
  assistantFileSchema,
  assistantUpdateSchema,
} from "../../../shared/validators/assistants";
import type { AuthedEnv } from "../../types";
import { assistantsRepo, toAssistantView } from "./assistants.repo";
import { activeAssistant, checkReferences, fromFile, listAssistants, readSettings, toFile } from "./assistants.service";

const notFound = { error: "not_found" as const, message: "That assistant no longer exists." };

const fileName = (name: string) =>
  `${
    name
      .replace(/[^\p{L}\p{N} _-]+/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "assistant"
  }.jarvis.json`;

/** Assistant profiles (S22). Ownership is checked on every route, and on every connection an assistant uses. */
export const assistantsRoutes = new Hono<AuthedEnv>()
  .get("/", async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const rows = await listAssistants(db, userId);
    const active = await activeAssistant(db, userId, await readSettings(db, userId));
    return c.json({ assistants: rows.map(toAssistantView), activeId: active.id }, 200);
  })
  .post("/", zValidator("json", assistantCreateSchema), async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const input = c.req.valid("json");
    const bad = await checkReferences(db, userId, input);
    if (bad) return c.json({ error: "invalid_input" as const, ...bad }, 400);
    await listAssistants(db, userId); // the default Jarvis always comes first
    return c.json(toAssistantView(await assistantsRepo(db).create(userId, input)), 201);
  })
  // An assistant file (export): connections by provider and name, never ids or keys.
  .post("/import", zValidator("json", assistantFileSchema), async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const { input, unmatched } = await fromFile(db, userId, c.req.valid("json"));
    await listAssistants(db, userId);
    const row = await assistantsRepo(db).create(userId, input);
    return c.json({ assistant: toAssistantView(row), unmatched }, 201);
  })
  .get("/:id/export", async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const row = await assistantsRepo(db).get(userId, c.req.param("id"));
    if (!row) return c.json(notFound, 404);
    c.header("content-disposition", `attachment; filename="${fileName(row.name)}"`);
    c.header("cache-control", "no-store");
    return c.json(await toFile(db, userId, row), 200);
  })
  .patch("/:id", zValidator("json", assistantUpdateSchema), async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const repo = assistantsRepo(db);
    const current = await repo.get(userId, c.req.param("id"));
    if (!current) return c.json(notFound, 404);
    const patch = c.req.valid("json");
    const bad = await checkReferences(db, userId, patch, current);
    if (bad) return c.json({ error: "invalid_input" as const, ...bad }, 400);
    const row = await repo.update(userId, current.id, patch);
    return row ? c.json(toAssistantView(row), 200) : c.json(notFound, 404);
  })
  .delete("/:id", async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const repo = assistantsRepo(db);
    if (!(await repo.get(userId, c.req.param("id")))) return c.json(notFound, 404);
    if ((await repo.list(userId)).length <= 1) {
      return c.json({ error: "last_assistant" as const, message: "Keep at least one assistant." }, 409);
    }
    await repo.remove(userId, c.req.param("id"));
    return c.body(null, 204);
  });

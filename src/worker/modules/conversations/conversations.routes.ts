import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { listConversationsQuery, renameConversationSchema } from "../../../shared/validators/conversations";
import type { AuthedEnv } from "../../types";
import { conversationsRepo, toStoredMessage } from "./conversations.repo";

const notFound = { error: "not_found" as const };

/** Conversation history. Ownership is checked on every route (IDOR, RISK-14). */
export const conversationsRoutes = new Hono<AuthedEnv>()
  .get("/", zValidator("query", listConversationsQuery), async (c) => {
    const { q } = c.req.valid("query");
    return c.json(await conversationsRepo(c.get("db")).list(c.get("user").id, q || undefined), 200);
  })
  .get("/:id", async (c) => {
    const repo = conversationsRepo(c.get("db"));
    const conv = await repo.get(c.get("user").id, c.req.param("id"));
    if (!conv) return c.json(notFound, 404);
    const rows = await repo.messages(conv.id);
    const visible = rows.filter((m) => m.role === "user" || m.role === "assistant");
    return c.json({ ...conv, messages: visible.map(toStoredMessage) }, 200);
  })
  .patch("/:id", zValidator("json", renameConversationSchema), async (c) => {
    const conv = await conversationsRepo(c.get("db")).rename(
      c.get("user").id,
      c.req.param("id"),
      c.req.valid("json").title,
    );
    return conv ? c.json(conv, 200) : c.json(notFound, 404);
  })
  .delete("/:id", async (c) =>
    (await conversationsRepo(c.get("db")).remove(c.get("user").id, c.req.param("id")))
      ? c.body(null, 204)
      : c.json(notFound, 404),
  );

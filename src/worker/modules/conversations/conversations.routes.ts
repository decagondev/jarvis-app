import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { visionSupport } from "../../../shared/attachments/vision";
import { withoutUnavailable } from "../../../shared/tools/registry";
import { unavailableWebTools } from "../../../shared/tools/web";
import { chatRequestSchema } from "../../../shared/validators/chat";
import {
  listConversationsQuery,
  renameConversationSchema,
  saveReplySchema,
  trimReplySchema,
} from "../../../shared/validators/conversations";
import { limitItems, rateLimit } from "../../middleware/rate-limit";
import type { AuthedEnv } from "../../types";
import { turnAssistant } from "../assistants/turn-assistant";
import { attachmentsRepo } from "../attachments/attachments.repo";
import { cantSee } from "../attachments/vision";
import { personaWithMemory } from "../memories/turn-memory";
import { recordChatUsage } from "../usage/record";
import { conversationsRepo, toStoredMessage } from "./conversations.repo";
import { prepareTurn, trimLastReply } from "./conversations.service";

const notFound = { error: "not_found" as const };

/** Conversation history. Ownership is checked on every route (IDOR, RISK-14). */
export const conversationsRoutes = new Hono<AuthedEnv>()
  .get("/", zValidator("query", listConversationsQuery), async (c) => {
    const { q } = c.req.valid("query");
    return c.json(await conversationsRepo(c.get("db")).list(c.get("user").id, q || undefined), 200);
  })
  // Browser-direct turns (S12): the browser calls the model, the server still owns history. Records the
  // user's message (or drops the last reply to regenerate) and returns the stored history to send.
  .post("/turns", rateLimit("chat"), zValidator("json", chatRequestSchema), async (c) => {
    const db = c.get("db");
    const userId = c.get("user").id;
    const body = c.req.valid("json");
    const chosen = await turnAssistant(db, userId, body);
    if (!chosen) return c.json({ error: "not_found" as const, message: "That assistant no longer exists." }, 404);
    const limited = await limitItems(c, "attachments", body.attachments?.length ?? 0);
    if (limited) return limited;
    // The page knows its model; a known blind one gets no images (S44).
    const sees = !body.model || visionSupport("custom", body.model) !== "no";
    if (!sees && body.attachments?.some((a) => a.kind === "image")) return c.json(cantSee(body.model ?? ""), 400);
    const turn = await prepareTurn(conversationsRepo(db), userId, body, chosen.assistant.id, {
      files: attachmentsRepo(db),
      sees,
    });
    if (!turn.ok) return c.json({ error: turn.error, message: turn.message }, turn.status);
    const { persona } = await personaWithMemory(db, userId, chosen.assistant, turn.history, body.spoken);
    return c.json(
      {
        conversation: turn.conversation,
        history: turn.history,
        persona,
        // The assistant's tools, less any this server can't run (S25: web search without a key).
        tools: withoutUnavailable(chosen.assistant.tools, unavailableWebTools(c.get("container").web)),
        // The page's memory tools use this assistant's memory scope (S24).
        assistantId: chosen.assistant.id,
      },
      200,
    );
  })
  .post("/:id/messages", zValidator("json", saveReplySchema), async (c) => {
    const repo = conversationsRepo(c.get("db"));
    const conv = await repo.get(c.get("user").id, c.req.param("id"));
    if (!conv) return c.json(notFound, 404);
    const reply = c.req.valid("json");
    // The attachments the turn sent, on the message it answers (S44).
    const asked = (await repo.messages(conv.id)).filter((m) => m.role === "user").at(-1);
    const attached = asked ? await attachmentsRepo(c.get("db")).count(asked.id) : 0;
    const row = await repo.addMessage({
      conversationId: conv.id,
      role: "assistant",
      content: reply.content,
      partial: reply.partial,
      providerKind: reply.providerKind ?? null,
      modelId: reply.modelId ?? null,
      ttftMs: reply.ttftMs ?? null,
      latencyMs: reply.latencyMs ?? null,
      inputTokens: reply.inputTokens ?? null,
      outputTokens: reply.outputTokens ?? null,
      toolCallsJson: reply.tools?.length ? JSON.stringify(reply.tools) : null,
    });
    await repo.touch(conv.id);
    // A browser-direct turn's usage, as the page measured it (S26). Bounded by the save schema.
    await recordChatUsage(c.get("db"), c.get("user").id, {
      transport: "browser",
      provider: reply.providerKind ?? "unknown",
      model: reply.modelId ?? null,
      connectionId: null,
      conversationId: conv.id,
      inputTokens: reply.inputTokens ?? null,
      outputTokens: reply.outputTokens ?? null,
      ttftMs: reply.ttftMs ?? null,
      totalMs: reply.latencyMs ?? null,
      attachments: attached,
    });
    return c.json(toStoredMessage(row), 201);
  })
  // Barge-in (S20): the user talked over the reply, so keep only what Jarvis had said.
  .patch("/:id/last-reply", zValidator("json", trimReplySchema), async (c) => {
    const repo = conversationsRepo(c.get("db"));
    const result = await trimLastReply(repo, c.get("user").id, c.req.param("id"), c.req.valid("json").content);
    if (!result.ok) return c.json({ error: result.error, message: result.message }, result.status);
    await repo.touch(c.req.param("id"));
    return c.json(toStoredMessage(result.message), 200);
  })
  .get("/:id", async (c) => {
    const repo = conversationsRepo(c.get("db"));
    const conv = await repo.get(c.get("user").id, c.req.param("id"));
    if (!conv) return c.json(notFound, 404);
    const rows = await repo.messages(conv.id);
    const visible = rows.filter((m) => m.role === "user" || m.role === "assistant");
    const attached = await attachmentsRepo(c.get("db")).metaByMessage(conv.id);
    return c.json(
      {
        ...conv,
        messages: visible.map((m) => {
          const files = attached.get(m.id);
          return files ? { ...toStoredMessage(m), attachments: files } : toStoredMessage(m);
        }),
      },
      200,
    );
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

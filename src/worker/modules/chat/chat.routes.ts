import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { roundCoordinate } from "../../../shared/ports/web";
import { isTimeZone } from "../../../shared/tools/datetime";
import { createToolRegistry, withoutUnavailable } from "../../../shared/tools/registry";
import { unavailableWebTools } from "../../../shared/tools/web";
import { chatRequestSchema } from "../../../shared/validators/chat";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { models } from "../../db/schema";
import type { AuthedEnv } from "../../types";
import { turnAssistant } from "../assistants/turn-assistant";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { conversationsRepo } from "../conversations/conversations.repo";
import { personaWithMemory } from "../memories/turn-memory";
import { recordChatUsage } from "../usage/record";
import { planChat, prepareTurn, runChat, saveReply, type TurnOutcome } from "./chat.service";

/**
 * `POST /api/chat`: validates, picks the connection and model, records the user's message, then
 * streams Server-Sent Events and saves the reply (partial if stopped). The upstream request is tied to
 * the client's connection, so closing it (Stop, barge-in) cancels the provider call (RISK-07).
 */
export const chatRoutes = new Hono<AuthedEnv>()
  .onError((err, c) => {
    if (err instanceof VaultConfigError) return c.json({ error: "vault_not_configured" as const }, 503);
    if (err instanceof VaultOpenError) return c.json({ error: "key_unreadable" as const }, 409);
    if (err instanceof ConnectionInputError) {
      return c.json({ error: "invalid_input" as const, message: err.message }, 400);
    }
    throw err;
  })
  .post("/", zValidator("json", chatRequestSchema), async (c) => {
    const body = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user").id;
    const chosen = await turnAssistant(db, userId, body);
    if (!chosen) return c.json({ error: "not_found" as const, message: "That assistant no longer exists." }, 404);
    const plan = await planChat(connectionDeps(c), userId, body, chosen.settings);
    if (!plan.ok) return c.json({ error: plan.error, message: plan.message }, plan.error === "not_found" ? 404 : 400);

    const repo = conversationsRepo(db);
    const turn = await prepareTurn(repo, userId, body, chosen.assistant.id);
    if (!turn.ok) return c.json({ error: turn.error, message: turn.message }, turn.status);

    const cached = await db
      .select({ contextWindow: models.contextWindow, supportsTools: models.supportsTools })
      .from(models)
      .where(and(eq(models.connectionId, plan.row.id), eq(models.modelId, plan.model)))
      .get();

    const { persona, memory } = await personaWithMemory(db, userId, chosen.assistant, turn.history);
    const web = c.get("container").web;
    const upstream = new AbortController();
    const signal = AbortSignal.any([c.req.raw.signal, upstream.signal]);
    // Registered before streaming: when the client disconnects (Stop) the runtime would otherwise end
    // the invocation before the partial reply is saved (BUG-016).
    let settle!: () => void;
    const finished = new Promise<void>((resolve) => {
      settle = resolve;
    });
    try {
      c.executionCtx.waitUntil(finished);
    } catch {
      // no execution context (tests)
    }
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => upstream.abort());
      await stream.writeSSE({
        event: "meta",
        data: JSON.stringify({
          conversationId: turn.conversation.id,
          title: turn.conversation.title,
          connectionId: plan.row.id,
          connectionLabel: plan.row.label,
          providerKind: plan.row.kind,
          model: plan.model,
        }),
      });
      let metrics = { ttftMs: null as number | null, totalMs: 0 };
      const run = runChat(plan, turn.history, {
        signal,
        contextWindow: cached?.contextWindow,
        persona,
        memory,
        web,
        location: body.location
          ? { latitude: roundCoordinate(body.location.latitude), longitude: roundCoordinate(body.location.longitude) }
          : undefined,
        // The assistant's allowed tools (S23), unless the model is known not to take tools, less any this server
        // can't run (S25).
        tools:
          cached?.supportsTools === false
            ? null
            : createToolRegistry(withoutUnavailable(chosen.assistant.tools, unavailableWebTools(web))),
        timeZone: body.timeZone && isTimeZone(body.timeZone) ? body.timeZone : "UTC",
      });
      let outcome: TurnOutcome = {
        text: "",
        finishReason: "aborted",
        usage: null,
        ttftMs: null,
        totalMs: 0,
        tools: [],
      };
      try {
        while (true) {
          const step = await run.next();
          if (step.done) {
            outcome = step.value;
            break;
          }
          const event = step.value;
          if (stream.aborted || signal.aborted) {
            upstream.abort();
            continue; // drain so the adapter reports `done: aborted` and the outcome is complete
          }
          if (event.type === "metrics") metrics = { ttftMs: event.ttftMs, totalMs: event.totalMs };
          else if (event.type === "delta")
            await stream.writeSSE({ event: "delta", data: JSON.stringify({ text: event.text }) });
          else if (event.type === "tool") await stream.writeSSE({ event: "tool", data: JSON.stringify(event.run) });
          else if (event.type === "usage") {
            await stream.writeSSE({
              event: "usage",
              data: JSON.stringify({ inputTokens: event.inputTokens, outputTokens: event.outputTokens }),
            });
          } else if (event.type === "done") {
            await stream.writeSSE({
              event: "done",
              data: JSON.stringify({ finishReason: event.finishReason, ...metrics }),
            });
          } else if (event.type === "error") {
            await stream.writeSSE({ event: "error", data: JSON.stringify(event.error) });
          }
        }
      } finally {
        try {
          await saveReply(repo, turn.conversation.id, plan, outcome);
          // Every turn that produced something is counted (S26), stopped ones included: the tokens were used.
          if (outcome.text.trim() || outcome.tools.length || outcome.usage) {
            await recordChatUsage(db, userId, {
              transport: "server",
              provider: plan.row.kind,
              model: plan.model,
              connectionId: plan.row.id,
              conversationId: turn.conversation.id,
              inputTokens: outcome.usage?.inputTokens ?? null,
              outputTokens: outcome.usage?.outputTokens ?? null,
              ttftMs: outcome.ttftMs,
              totalMs: outcome.totalMs,
            });
          }
        } finally {
          settle();
        }
      }
    });
  });

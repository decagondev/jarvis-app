import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { visionSupport } from "../../../shared/attachments/vision";
import { fallbackChatModel } from "../../../shared/chat/fallback";
import type { ProviderError } from "../../../shared/errors";
import { roundCoordinate } from "../../../shared/ports/web";
import { isTimeZone } from "../../../shared/tools/datetime";
import { createToolRegistry, withoutUnavailable } from "../../../shared/tools/registry";
import { unavailableWebTools } from "../../../shared/tools/web";
import { chatRequestSchema, turnAction } from "../../../shared/validators/chat";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { models } from "../../db/schema";
import { limitItems, rateLimit } from "../../middleware/rate-limit";
import type { AuthedEnv } from "../../types";
import { turnAssistant } from "../assistants/turn-assistant";
import { attachmentsRepo } from "../attachments/attachments.repo";
import { cantSee } from "../attachments/vision";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { conversationsRepo } from "../conversations/conversations.repo";
import { personaWithMemory } from "../memories/turn-memory";
import { recordChatUsage } from "../usage/record";
import { type ChatPlan, planChat, prepareTurn, runChat, saveReply, type TurnOutcome } from "./chat.service";

type Plan = Extract<ChatPlan, { ok: true }>;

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
  .post("/", rateLimit("chat"), zValidator("json", chatRequestSchema), async (c) => {
    const body = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user").id;
    const chosen = await turnAssistant(db, userId, body);
    if (!chosen) return c.json({ error: "not_found" as const, message: "That assistant no longer exists." }, 404);
    const plan = await planChat(connectionDeps(c), userId, body, chosen.settings);
    if (!plan.ok) return c.json({ error: plan.error, message: plan.message }, plan.error === "not_found" ? 404 : 400);

    const limited = await limitItems(c, "attachments", body.attachments?.length ?? 0);
    if (limited) return limited;
    const cached = await db
      .select({
        contextWindow: models.contextWindow,
        supportsTools: models.supportsTools,
        supportsVision: models.supportsVision,
      })
      .from(models)
      .where(and(eq(models.connectionId, plan.row.id), eq(models.modelId, plan.model)))
      .get();
    // A model that can't see is told so before anything is saved or sent (S44).
    const sees = visionSupport(plan.row.kind, plan.model, cached?.supportsVision) !== "no";
    if (!sees && body.attachments?.some((a) => a.kind === "image")) return c.json(cantSee(plan.model), 400);

    const repo = conversationsRepo(db);
    const turn = await prepareTurn(repo, userId, body, chosen.assistant.id, { files: attachmentsRepo(db), sees });
    if (!turn.ok) return c.json({ error: turn.error, message: turn.message }, turn.status);

    const { persona, memory } = await personaWithMemory(db, userId, chosen.assistant, turn.history, body.spoken);
    // The assistant's fallbacks (S27): each a server chat connection of the caller's. One that no longer exists
    // or can't be opened is skipped, so a stale fallback never breaks the turn.
    const candidates: Plan[] = [plan];
    for (const f of chosen.assistant.fallbacks ?? []) {
      try {
        const next = await planChat(
          connectionDeps(c),
          userId,
          { connectionId: f.connectionId, model: f.model },
          chosen.settings,
        );
        if (next.ok) candidates.push(next);
      } catch {
        // unreadable key or refused base URL: leave it out
      }
    }
    const switches: { from: Plan; to: Plan; error: ProviderError }[] = [];
    const chain = fallbackChatModel(candidates, (from, to, error) => switches.push({ from, to, error }));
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
      const run = runChat({ ...plan, chat: chain }, turn.history, {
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
          // A fallback took over before the reply started: say which model answers instead, and why.
          for (const { from, to, error } of switches.splice(0)) {
            await stream.writeSSE({
              event: "fallback",
              data: JSON.stringify({
                from: { connectionLabel: from.row.label, model: from.model },
                to: {
                  connectionId: to.row.id,
                  connectionLabel: to.row.label,
                  providerKind: to.row.kind,
                  model: to.model,
                },
                reason: error.kind,
              }),
            });
          }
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
          // Saved and counted against the model that actually answered.
          const used = chain.current();
          const first = body.content && !turn.history.some((m) => m.role === "assistant");
          await saveReply(repo, turn.conversation.id, used, outcome, first ? body.content : undefined);
          // Every turn that produced something is counted (S26), stopped ones included: the tokens were used.
          if (outcome.text.trim() || outcome.tools.length || outcome.usage) {
            await recordChatUsage(db, userId, {
              transport: "server",
              provider: used.row.kind,
              model: used.model,
              connectionId: used.row.id,
              conversationId: turn.conversation.id,
              inputTokens: outcome.usage?.inputTokens ?? null,
              outputTokens: outcome.usage?.outputTokens ?? null,
              ttftMs: outcome.ttftMs,
              totalMs: outcome.totalMs,
              attachments: body.attachments?.length ?? 0,
              action: turnAction(body),
            });
          }
        } finally {
          settle();
        }
      }
    });
  });

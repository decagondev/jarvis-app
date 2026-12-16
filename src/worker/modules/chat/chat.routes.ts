import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { chatRequestSchema } from "../../../shared/validators/chat";
import { DEFAULT_SETTINGS } from "../../../shared/validators/settings";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import { userSettings } from "../../db/schema";
import type { AuthedEnv } from "../../types";
import { ConnectionInputError } from "../connections/connections.service";
import { connectionDeps } from "../connections/deps";
import { planChat, runChat } from "./chat.service";

/**
 * `POST /api/chat`: validates, picks the connection and model, then streams Server-Sent Events. The
 * upstream request is tied to the client's connection, so closing it (Stop, barge-in) cancels the
 * provider call (RISK-07). Nothing is buffered.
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
    const userId = c.get("user").id;
    const settings =
      (await c
        .get("db")
        .select({
          theme: userSettings.theme,
          defaultConnectionId: userSettings.defaultConnectionId,
          defaultModelId: userSettings.defaultModelId,
        })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .get()) ?? DEFAULT_SETTINGS;
    const plan = await planChat(connectionDeps(c), userId, body, settings);
    if (!plan.ok) return c.json({ error: plan.error, message: plan.message }, plan.error === "not_found" ? 404 : 400);

    const upstream = new AbortController();
    const clientGone = c.req.raw.signal;
    const signal = AbortSignal.any([clientGone, upstream.signal]);
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => upstream.abort());
      await stream.writeSSE({
        event: "meta",
        data: JSON.stringify({
          connectionId: plan.row.id,
          connectionLabel: plan.row.label,
          providerKind: plan.row.kind,
          model: plan.model,
        }),
      });
      let metrics = { ttftMs: null as number | null, totalMs: 0 };
      for await (const event of runChat(plan, body, signal)) {
        if (stream.aborted || signal.aborted) {
          upstream.abort();
          break;
        }
        switch (event.type) {
          case "metrics":
            metrics = { ttftMs: event.ttftMs, totalMs: event.totalMs };
            break;
          case "delta":
            await stream.writeSSE({ event: "delta", data: JSON.stringify({ text: event.text }) });
            break;
          case "usage":
            await stream.writeSSE({
              event: "usage",
              data: JSON.stringify({ inputTokens: event.inputTokens, outputTokens: event.outputTokens }),
            });
            break;
          case "done":
            await stream.writeSSE({
              event: "done",
              data: JSON.stringify({ finishReason: event.finishReason, ...metrics }),
            });
            break;
          case "error":
            await stream.writeSSE({ event: "error", data: JSON.stringify(event.error) });
            break;
          case "tool_call":
            break; // tools arrive in S23
        }
      }
    });
  });

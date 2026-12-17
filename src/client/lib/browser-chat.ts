import { DEFAULT_MAX_TOKENS, DEFAULT_SYSTEM_PROMPT } from "../../shared/assistant/defaults";
import { DEFAULT_CONTEXT_WINDOW, recentMessagesStrategy, replyReserve } from "../../shared/chat/context";
import { runToolLoop } from "../../shared/chat/tool-loop";
import type { FetchLike } from "../../shared/llm/http/url";
import type { FinishReason } from "../../shared/ports/chat";
import type { ToolRun } from "../../shared/ports/tools";
import { roundCoordinate } from "../../shared/ports/web";
import { createToolRegistry } from "../../shared/tools/registry";
import type { ChatRequestBody, ChatStreamEvent } from "../../shared/validators/chat";
import type { ConnectionView } from "../../shared/validators/connections";
import type { PreparedTurnView, SaveReplyInput } from "../../shared/validators/conversations";
import { browserChatModel, pageFetch, unreachableHint } from "./browser-llm";
import { ChatStartFailure } from "./chat-client";
import { httpMemoryStore } from "./memory-client";
import { httpWebAccess } from "./web-client";

/** This page's IANA time zone, for the date and time tool (S23). */
export const pageTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export type BrowserTarget = {
  connection: ConnectionView;
  model: string;
  contextWindow?: number | null;
  /** False when the model is known not to take tools (S23). */
  supportsTools?: boolean;
  /** The provider's own vision flag for the model, when its list has one (S44). */
  supportsVision?: boolean;
};

async function prepare(body: ChatRequestBody, model: string, fetchImpl: FetchLike): Promise<PreparedTurnView> {
  const res = await fetchImpl("/api/conversations/turns", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      conversationId: body.conversationId,
      content: body.content,
      regenerate: body.regenerate,
      // Message actions (S46): the edited message, the reply regenerated, and another assistant for it.
      editOf: body.editOf,
      replyId: body.replyId,
      assistantId: body.assistantId,
      // A spoken turn's persona carries the voice guidance (S40).
      spoken: body.spoken || undefined,
      // Attachments are stored with the message (S44); the model lets the server leave images out for a blind one.
      attachments: body.attachments?.length ? body.attachments : undefined,
      model,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ChatStartFailure(
      res.status === 404 ? "not_found" : res.status === 429 ? "rate_limited" : "http",
      err.message ?? `The chat request failed (${res.status}).`,
    );
  }
  return res.json() as Promise<PreparedTurnView>;
}

/**
 * A turn on a browser-direct connection (S12). The server records the message and returns the stored
 * history; this page calls the model with the shared OpenAI-compatible adapter; the reply is saved back,
 * with `keepalive` so a Stop or a page change does not lose it. Yields the same events as `/api/chat`.
 */
export async function* streamBrowserChat(
  body: ChatRequestBody,
  signal: AbortSignal,
  target: BrowserTarget,
  fetchImpl: FetchLike = pageFetch,
): AsyncGenerator<ChatStreamEvent> {
  const { connection, model } = target;
  // A model that can't see is told so before anything is saved or sent (S44).
  if (
    body.attachments?.some((a) => a.kind === "image") &&
    (await import("../../shared/attachments/vision")).visionSupport(connection.kind, model, target.supportsVision) ===
      "no"
  ) {
    throw new ChatStartFailure(
      "http",
      `${model} can't see images. Choose a model with vision, or send the text without the image.`,
    );
  }
  const turn = await prepare(body, model, fetchImpl);
  const conversationId = turn.conversation.id;
  yield {
    event: "meta",
    data: {
      conversationId,
      title: turn.conversation.title,
      connectionId: connection.id,
      connectionLabel: connection.label,
      providerKind: connection.kind,
      model,
    },
  };

  // The assistant's persona (S22); older servers send none.
  const system = turn.persona?.system ?? DEFAULT_SYSTEM_PROMPT;
  const temperature = turn.persona?.temperature;
  const messages = recentMessagesStrategy.select(turn.history, {
    contextWindowTokens: target.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    reserveTokens: replyReserve(DEFAULT_MAX_TOKENS, system),
  });
  const started = performance.now();
  let text = "";
  let ttftMs: number | null = null;
  let finish: FinishReason | "error" = "aborted";
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  const tools: ToolRun[] = [];
  try {
    // The same tool loop as the Worker (S23); the built-in tools are shared code, so they run here too.
    for await (const ev of runToolLoop(
      browserChatModel(connection, fetchImpl),
      {
        model,
        system,
        maxTokens: DEFAULT_MAX_TOKENS,
        messages,
        ...(temperature !== undefined ? { temperature } : {}),
      },
      {
        tools: target.supportsTools === false ? null : createToolRegistry(turn.tools ?? null),
        ctx: {
          timeZone: pageTimeZone(),
          now: () => new Date(),
          signal,
          memory: httpMemoryStore(turn.assistantId, fetchImpl),
          // Web tools fetch through the Worker (S25); the server leaves web_search out when it has no key.
          web: httpWebAccess(fetchImpl, { search: !turn.tools || turn.tools.includes("web_search") }),
          location: body.location
            ? { latitude: roundCoordinate(body.location.latitude), longitude: roundCoordinate(body.location.longitude) }
            : undefined,
        },
        signal,
      },
    )) {
      if (ev.type === "tool") {
        tools.push(ev.run);
        yield { event: "tool", data: ev.run };
      } else if (ev.type === "delta") {
        if (ttftMs === null) ttftMs = Math.round(performance.now() - started);
        text += ev.text;
        yield { event: "delta", data: { text: ev.text } };
      } else if (ev.type === "usage") {
        usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
        yield { event: "usage", data: usage };
      } else if (ev.type === "done") {
        finish = ev.finishReason;
        yield {
          event: "done",
          data: { finishReason: ev.finishReason, ttftMs, totalMs: Math.round(performance.now() - started) },
        };
      } else if (ev.type === "error") {
        finish = "error";
        const hint = ev.error.kind === "network" ? unreachableHint(connection) : undefined;
        yield { event: "error", data: { ...ev.error, ...(hint ? { hint } : {}) } };
      }
    }
  } finally {
    if (text.trim() || tools.length) {
      const reply: SaveReplyInput = {
        content: text,
        ...(tools.length ? { tools } : {}),
        partial: finish !== "stop" && finish !== "length",
        providerKind: connection.kind,
        modelId: model,
        ttftMs,
        latencyMs: Math.round(performance.now() - started),
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        action: body.regenerate ? "regenerate" : body.editOf ? "edit" : "send",
      };
      // Not tied to `signal`: a stopped reply is still saved (as on the server path, BUG-016).
      const payload = JSON.stringify(reply);
      await fetchImpl(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        // Browsers cap keepalive bodies at 64 KB; longer replies are saved while the page stays open.
        keepalive: payload.length < 60_000,
      }).catch(() => undefined);
    }
  }
}

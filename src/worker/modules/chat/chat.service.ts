import { DEFAULT_MAX_TOKENS, DEFAULT_SYSTEM_PROMPT } from "../../../shared/assistant/defaults";
import { DEFAULT_CONTEXT_WINDOW, recentMessagesStrategy, titleFrom } from "../../../shared/chat/context";
import type { ChatEvent, ChatMessage, ChatModel, FinishReason } from "../../../shared/ports/chat";
import type { ContextStrategy } from "../../../shared/ports/context";
import type { ProviderKind } from "../../../shared/providers/presets";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import type { Settings } from "../../../shared/validators/settings";
import type { ConnectionRow } from "../connections/connections.repo";
import { type ConnectionsDeps, connectionsService } from "../connections/connections.service";
import type { conversationsRepo } from "../conversations/conversations.repo";

export type ChatPlan =
  | { ok: true; row: ConnectionRow; model: string; chat: ChatModel }
  | { ok: false; error: "no_model" | "not_found"; message: string };

/**
 * Chooses the connection and model for a turn (explicit, else the user's default), opens the key in
 * memory and builds the adapter. Throws vault and SSRF-guard errors for the route to map.
 */
export async function planChat(
  deps: ConnectionsDeps,
  userId: string,
  body: Pick<ChatRequestBody, "connectionId" | "model">,
  settings: Settings,
): Promise<ChatPlan> {
  const connectionId = body.connectionId ?? settings.defaultConnectionId;
  const model = body.model ?? (body.connectionId ? undefined : settings.defaultModelId) ?? undefined;
  if (!connectionId || !model) {
    return { ok: false, error: "no_model", message: "Choose a default model in Settings → Providers first." };
  }
  const row = await deps.repo.get(userId, connectionId);
  if (!row) return { ok: false, error: "not_found", message: "That connection no longer exists." };
  const preset = deps.providers.get(row.kind as ProviderKind);
  if (!preset.createChat) return { ok: false, error: "no_model", message: `${preset.label} cannot chat yet.` };
  const conn = await connectionsService(deps).resolve(row);
  return { ok: true, row, model, chat: preset.createChat(conn, deps.adapterDeps) };
}

type Repo = ReturnType<typeof conversationsRepo>;

export type PreparedTurn =
  | { ok: true; conversation: ConversationSummary; history: ChatMessage[] }
  | { ok: false; status: 400 | 404; error: "not_found" | "invalid_input"; message: string };

/**
 * Finds or creates the conversation, records the user's message (or drops the last reply when
 * regenerating) and returns the stored history to send.
 */
export async function prepareTurn(repo: Repo, userId: string, body: ChatRequestBody): Promise<PreparedTurn> {
  let conversation: ConversationSummary | null;
  if (body.conversationId) {
    conversation = await repo.get(userId, body.conversationId);
    if (!conversation)
      return { ok: false, status: 404, error: "not_found", message: "That conversation no longer exists." };
  } else {
    conversation = await repo.create(userId, titleFrom(body.content ?? ""));
  }
  if (body.content) {
    await repo.addMessage({ conversationId: conversation.id, role: "user", content: body.content });
  } else {
    const rows = await repo.messages(conversation.id);
    const last = rows.at(-1);
    if (last?.role === "assistant") await repo.deleteMessage(conversation.id, last.id);
  }
  const rows = await repo.messages(conversation.id);
  const history: ChatMessage[] = rows
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  if (history.at(-1)?.role !== "user") {
    return { ok: false, status: 400, error: "invalid_input", message: "There is no message to reply to." };
  }
  return { ok: true, conversation, history };
}

export type TurnOutcome = {
  text: string;
  finishReason: FinishReason | "error";
  usage: { inputTokens: number; outputTokens: number } | null;
  ttftMs: number | null;
  totalMs: number;
};

/** Runs the turn, trimming history to the model's window, and reports metrics plus the final outcome. */
export async function* runChat(
  plan: Extract<ChatPlan, { ok: true }>,
  history: ChatMessage[],
  opts: { signal: AbortSignal; contextWindow?: number | null; strategy?: ContextStrategy; now?: () => number },
): AsyncGenerator<ChatEvent | { type: "metrics"; ttftMs: number | null; totalMs: number }, TurnOutcome> {
  const now = opts.now ?? Date.now;
  const strategy = opts.strategy ?? recentMessagesStrategy;
  const messages = strategy.select(history, {
    contextWindowTokens: opts.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    reserveTokens: DEFAULT_MAX_TOKENS + Math.ceil(DEFAULT_SYSTEM_PROMPT.length / 4),
  });
  const started = now();
  const outcome: TurnOutcome = { text: "", finishReason: "error", usage: null, ttftMs: null, totalMs: 0 };
  for await (const event of plan.chat.stream(
    { model: plan.model, system: DEFAULT_SYSTEM_PROMPT, maxTokens: DEFAULT_MAX_TOKENS, messages },
    opts.signal,
  )) {
    if (event.type === "delta") {
      if (outcome.ttftMs === null) outcome.ttftMs = now() - started;
      outcome.text += event.text;
    } else if (event.type === "usage") {
      outcome.usage = { inputTokens: event.inputTokens, outputTokens: event.outputTokens };
    } else if (event.type === "done") {
      outcome.finishReason = event.finishReason;
      outcome.totalMs = now() - started;
      yield { type: "metrics", ttftMs: outcome.ttftMs, totalMs: outcome.totalMs };
    }
    yield event;
  }
  if (!outcome.totalMs) outcome.totalMs = now() - started;
  return outcome;
}

/**
 * Saves the reply: complete replies as is; stopped, cut-off or failed replies that produced text are
 * kept with `partial` set; a failure with no text saves nothing (the user can retry).
 */
export async function saveReply(
  repo: Repo,
  conversationId: string,
  plan: Extract<ChatPlan, { ok: true }>,
  outcome: TurnOutcome,
) {
  if (outcome.text.trim()) {
    await repo.addMessage({
      conversationId,
      role: "assistant",
      content: outcome.text,
      partial: outcome.finishReason !== "stop" && outcome.finishReason !== "length",
      providerKind: plan.row.kind,
      modelId: plan.model,
      inputTokens: outcome.usage?.inputTokens ?? null,
      outputTokens: outcome.usage?.outputTokens ?? null,
      ttftMs: outcome.ttftMs,
      latencyMs: outcome.totalMs,
    });
  }
  await repo.touch(conversationId);
}

import { DEFAULT_MAX_TOKENS, DEFAULT_SYSTEM_PROMPT } from "../../../shared/assistant/defaults";
import { DEFAULT_CONTEXT_WINDOW, recentMessagesStrategy, replyReserve } from "../../../shared/chat/context";
import { autoTitle } from "../../../shared/chat/library";
import { runToolLoop, type ToolLoopEvent } from "../../../shared/chat/tool-loop";
import type { ChatMessage, ChatModel, FinishReason } from "../../../shared/ports/chat";
import type { ContextStrategy } from "../../../shared/ports/context";
import type { MemoryStore } from "../../../shared/ports/memory";
import type { ToolContext, ToolRun } from "../../../shared/ports/tools";
import type { ProviderKind } from "../../../shared/providers/presets";
import type { ToolRegistry } from "../../../shared/tools/registry";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { Settings } from "../../../shared/validators/settings";
import type { ConnectionRow } from "../connections/connections.repo";
import { type ConnectionsDeps, connectionsService } from "../connections/connections.service";
import type { conversationsRepo } from "../conversations/conversations.repo";
import { versionGroup } from "../conversations/conversations.service";

export { prepareTurn } from "../conversations/conversations.service";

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

export type TurnOutcome = {
  text: string;
  finishReason: FinishReason | "error";
  usage: { inputTokens: number; outputTokens: number } | null;
  ttftMs: number | null;
  totalMs: number;
  /** The tool calls the reply made (S23). */
  tools: ToolRun[];
};

/** Runs the turn, trimming history to the model's window, and reports metrics plus the final outcome. */
export async function* runChat(
  plan: Extract<ChatPlan, { ok: true }>,
  history: ChatMessage[],
  opts: {
    signal: AbortSignal;
    contextWindow?: number | null;
    strategy?: ContextStrategy;
    now?: () => number;
    /** The assistant's instructions and temperature (S22). */
    persona?: { system: string; temperature?: number };
    /** The tools this turn may use (S23); null or absent offers none. */
    tools?: ToolRegistry | null;
    /** The user's time zone, for the date and time tool. */
    timeZone?: string;
    /** The memory scope the memory tools use (S24). */
    memory?: MemoryStore;
    /** Web access and the device's location for the web tools (S25). */
    web?: ToolContext["web"];
    location?: ToolContext["location"];
  },
): AsyncGenerator<ToolLoopEvent | { type: "metrics"; ttftMs: number | null; totalMs: number }, TurnOutcome> {
  const now = opts.now ?? Date.now;
  const strategy = opts.strategy ?? recentMessagesStrategy;
  const system = opts.persona?.system ?? DEFAULT_SYSTEM_PROMPT;
  const messages = strategy.select(history, {
    contextWindowTokens: opts.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    reserveTokens: replyReserve(DEFAULT_MAX_TOKENS, system),
  });
  const started = now();
  const outcome: TurnOutcome = { text: "", finishReason: "error", usage: null, ttftMs: null, totalMs: 0, tools: [] };
  for await (const event of runToolLoop(
    plan.chat,
    {
      model: plan.model,
      system,
      maxTokens: DEFAULT_MAX_TOKENS,
      messages,
      ...(opts.persona?.temperature !== undefined ? { temperature: opts.persona.temperature } : {}),
    },
    {
      tools: opts.tools ?? null,
      ctx: {
        timeZone: opts.timeZone ?? "UTC",
        now: () => new Date(now()),
        signal: opts.signal,
        memory: opts.memory,
        web: opts.web,
        location: opts.location,
      },
      signal: opts.signal,
    },
  )) {
    if (event.type === "delta") {
      if (outcome.ttftMs === null) outcome.ttftMs = now() - started;
      outcome.text += event.text;
    } else if (event.type === "tool") {
      outcome.tools.push(event.run);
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
 * kept with `partial` set; a failure with no text saves nothing (the user can retry). The first reply
 * gives the conversation a short title from the exchange (S45), unless the user has named it.
 */
export async function saveReply(
  repo: Repo,
  conversationId: string,
  plan: Extract<ChatPlan, { ok: true }>,
  outcome: TurnOutcome,
  /** The user's message, when this is the conversation's first reply. */
  firstAsked?: string,
) {
  if (firstAsked !== undefined && outcome.text.trim()) {
    await repo.autoTitle(conversationId, autoTitle(firstAsked, outcome.text));
  }
  if (outcome.text.trim() || outcome.tools.length) {
    await repo.addMessage({
      conversationId,
      role: "assistant",
      // Another version of a regenerated reply (S46).
      versionOf: versionGroup(await repo.allMessages(conversationId)),
      content: outcome.text,
      partial: outcome.finishReason !== "stop" && outcome.finishReason !== "length",
      providerKind: plan.row.kind,
      modelId: plan.model,
      inputTokens: outcome.usage?.inputTokens ?? null,
      outputTokens: outcome.usage?.outputTokens ?? null,
      ttftMs: outcome.ttftMs,
      latencyMs: outcome.totalMs,
      toolCallsJson: outcome.tools.length ? JSON.stringify(outcome.tools) : null,
    });
  }
  await repo.touch(conversationId);
}

import { DEFAULT_MAX_TOKENS, DEFAULT_SYSTEM_PROMPT } from "../../../shared/assistant/defaults";
import type { ChatEvent, ChatModel } from "../../../shared/ports/chat";
import type { ProviderKind } from "../../../shared/providers/presets";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { Settings } from "../../../shared/validators/settings";
import type { ConnectionRow } from "../connections/connections.repo";
import { type ConnectionsDeps, connectionsService } from "../connections/connections.service";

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
  body: ChatRequestBody,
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

/** Runs the turn and measures time to first token and total time. */
export async function* runChat(
  plan: Extract<ChatPlan, { ok: true }>,
  body: ChatRequestBody,
  signal: AbortSignal,
  now: () => number = Date.now,
): AsyncGenerator<ChatEvent | { type: "metrics"; ttftMs: number | null; totalMs: number }> {
  const started = now();
  let ttft: number | null = null;
  for await (const event of plan.chat.stream(
    { model: plan.model, system: DEFAULT_SYSTEM_PROMPT, maxTokens: DEFAULT_MAX_TOKENS, messages: body.messages },
    signal,
  )) {
    if (event.type === "delta" && ttft === null) ttft = now() - started;
    if (event.type === "done") yield { type: "metrics", ttftMs: ttft, totalMs: now() - started };
    yield event;
  }
}

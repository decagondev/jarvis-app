import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import type { ModelListResponse } from "../../../shared/validators/models";
import { type BrowserTarget, pageTimeZone, streamBrowserChat } from "../../lib/browser-chat";
import { ChatStartFailure, streamChat } from "../../lib/chat-client";
import { turnLocation } from "../../lib/location";
import { assistantsQuery, settingsWith, useAssistants } from "../assistants/useAssistants";
import { CONVERSATIONS_KEY } from "../conversations/useConversations";
import { connectionsQuery, useConnections } from "../providers/useConnections";
import { modelsKey } from "../providers/useModels";
import { SAVE_SETTINGS_KEY, settingsQuery, useSettings } from "../settings/useSettings";
import type { StreamFn } from "./useChat";

/**
 * Chooses where a turn runs: through the Worker (`/api/chat`), or from this page for a browser-direct
 * connection such as Ollama on this computer (S12). Both yield the same events.
 *
 * The choice waits for the settings, assistants and connections to load (BUG-029): sent too early, a
 * browser-direct turn would otherwise go to the server, which refuses it. It also waits for a settings save
 * in flight (BUG-031): the page shows a new default model at once, but the server must have it first.
 */
/** Resolves once `done()` is true, checking every 25 ms, and gives up waiting after `maxMs`. */
export async function settled(done: () => boolean, maxMs = 5_000) {
  for (let waited = 0; !done() && waited < maxMs; waited += 25) await new Promise((r) => setTimeout(r, 25));
}

export function useTurnStream(): StreamFn {
  // Subscribed so the lists stay loaded and fresh while the chat is on screen.
  useSettings();
  useAssistants();
  useConnections();
  const qc = useQueryClient();

  return useCallback<StreamFn>(
    (body, signal) =>
      (async function* () {
        await settled(() => qc.isMutating({ mutationKey: SAVE_SETTINGS_KEY }) === 0);
        const [settings, assistants, list, location] = await Promise.all([
          qc.ensureQueryData(settingsQuery).catch(() => undefined),
          qc.ensureQueryData(assistantsQuery).catch(() => undefined),
          qc.ensureQueryData(connectionsQuery).catch(() => undefined),
          // With location turned on for this device (S25), the turn carries its rounded coordinates.
          turnLocation(),
        ]);
        const turnBody = location ? { ...body, location } : body;
        // The assistant's model wins over the default (S22), as on the server: a saved conversation's own
        // assistant, else the active one.
        const recorded = body.conversationId
          ? qc
              .getQueriesData<ConversationSummary[]>({ queryKey: CONVERSATIONS_KEY })
              .flatMap(([, rows]) => (Array.isArray(rows) ? rows : []))
              .find((c) => c.id === body.conversationId)?.assistantId
          : null;
        const defaults = settings && settingsWith(settings, assistants, recorded);
        const connectionId = body.connectionId ?? defaults?.defaultConnectionId ?? null;
        const connection = list?.find((c) => c.id === connectionId);
        if (connection?.transport !== "browser") {
          yield* streamChat({ ...turnBody, timeZone: pageTimeZone() }, signal);
          return;
        }
        const model = body.model ?? (body.connectionId ? undefined : defaults?.defaultModelId) ?? undefined;
        if (!model) throw new ChatStartFailure("no_model", "Choose a default model in Settings → Providers first.");
        const cached = qc.getQueryData<ModelListResponse>(modelsKey(connection.id));
        const target: BrowserTarget = {
          connection,
          model,
          contextWindow: cached?.models.find((m) => m.id === model)?.contextWindow ?? null,
          supportsTools: cached?.models.find((m) => m.id === model)?.supportsTools,
          supportsVision: cached?.models.find((m) => m.id === model)?.supportsVision,
        };
        yield* streamBrowserChat(turnBody, signal, target);
      })(),
    [qc],
  );
}

/**
 * The model the next turn will use and the provider's vision flag for it (S44), resolved as {@link useTurnStream}
 * does, so the composer can say before an image is sent that the model can't see it.
 */
export type TurnModel = { kind: string; model: string; flag?: boolean };

export function useTurnModel(conversationId: string | null): TurnModel | null {
  const settings = useSettings().data;
  const assistants = useAssistants().data;
  const list = useConnections().data;
  const qc = useQueryClient();
  if (!settings) return null;
  const recorded = conversationId
    ? qc
        .getQueriesData<ConversationSummary[]>({ queryKey: CONVERSATIONS_KEY })
        .flatMap(([, rows]) => (Array.isArray(rows) ? rows : []))
        .find((c) => c.id === conversationId)?.assistantId
    : null;
  const defaults = settingsWith(settings, assistants, recorded);
  const connection = list?.find((c) => c.id === defaults.defaultConnectionId);
  const model = defaults.defaultModelId;
  if (!connection || !model) return null;
  const flag = qc
    .getQueryData<ModelListResponse>(modelsKey(connection.id))
    ?.models.find((m) => m.id === model)?.supportsVision;
  return { kind: connection.kind, model, flag };
}

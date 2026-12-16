import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import type { ModelListResponse } from "../../../shared/validators/models";
import { type BrowserTarget, pageTimeZone, streamBrowserChat } from "../../lib/browser-chat";
import { ChatStartFailure, streamChat } from "../../lib/chat-client";
import { settingsWith, useAssistants } from "../assistants/useAssistants";
import { CONVERSATIONS_KEY } from "../conversations/useConversations";
import { useConnections } from "../providers/useConnections";
import { modelsKey } from "../providers/useModels";
import { useSettings } from "../settings/useSettings";
import type { StreamFn } from "./useChat";

/**
 * Chooses where a turn runs: through the Worker (`/api/chat`), or from this page for a browser-direct
 * connection such as Ollama on this computer (S12). Both yield the same events.
 */
export function useTurnStream(): StreamFn {
  const settings = useSettings().data;
  const assistants = useAssistants().data;
  const connections = useConnections();
  const qc = useQueryClient();
  const list = connections.data;

  return useCallback<StreamFn>(
    (body, signal) => {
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
      if (connection?.transport !== "browser") return streamChat({ ...body, timeZone: pageTimeZone() }, signal);
      const model = body.model ?? (body.connectionId ? undefined : defaults?.defaultModelId) ?? undefined;
      if (!model) {
        return (async function* () {
          yield* [];
          throw new ChatStartFailure("no_model", "Choose a default model in Settings → Providers first.");
        })();
      }
      const cached = qc.getQueryData<ModelListResponse>(modelsKey(connection.id));
      const target: BrowserTarget = {
        connection,
        model,
        contextWindow: cached?.models.find((m) => m.id === model)?.contextWindow ?? null,
        supportsTools: cached?.models.find((m) => m.id === model)?.supportsTools,
      };
      return streamBrowserChat(body, signal, target);
    },
    [settings, assistants, list, qc],
  );
}

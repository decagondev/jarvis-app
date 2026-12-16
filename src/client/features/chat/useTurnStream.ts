import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ModelListResponse } from "../../../shared/validators/models";
import { type BrowserTarget, streamBrowserChat } from "../../lib/browser-chat";
import { ChatStartFailure, streamChat } from "../../lib/chat-client";
import { useConnections } from "../providers/useConnections";
import { modelsKey } from "../providers/useModels";
import { useSettings } from "../settings/useSettings";
import type { StreamFn } from "./useChat";

/**
 * Chooses where a turn runs: through the Worker (`/api/chat`), or from this page for a browser-direct
 * connection such as Ollama on this computer (S12). Both yield the same events.
 */
export function useTurnStream(): StreamFn {
  const settings = useSettings();
  const connections = useConnections();
  const qc = useQueryClient();
  const defaults = settings.data;
  const list = connections.data;

  return useCallback<StreamFn>(
    (body, signal) => {
      const connectionId = body.connectionId ?? defaults?.defaultConnectionId ?? null;
      const connection = list?.find((c) => c.id === connectionId);
      if (connection?.transport !== "browser") return streamChat(body, signal);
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
      };
      return streamBrowserChat(body, signal, target);
    },
    [defaults, list, qc],
  );
}

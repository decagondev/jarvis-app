import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CatalogError } from "../../../shared/ports/models";
import type { ConnectionView } from "../../../shared/validators/connections";
import type { ModelListResponse } from "../../../shared/validators/models";
import { api } from "../../lib/api";
import { browserCatalog, unreachableHint } from "../../lib/browser-llm";
import { useConnections } from "./useConnections";

export const modelsKey = (connectionId: string) => ["models", connectionId] as const;

/** Browser-direct connections (S12) list models from this page; nothing is cached on the server. */
export async function listFromBrowser(connection: ConnectionView, signal?: AbortSignal): Promise<ModelListResponse> {
  try {
    const models = await browserCatalog(connection).list(signal ?? new AbortController().signal);
    return { models, fetchedAt: Date.now() };
  } catch (err) {
    const kind = err instanceof CatalogError ? err.kind : "network";
    const base = err instanceof CatalogError && kind !== "network" ? err.message : "Not reachable from this browser.";
    return { models: [], fetchedAt: null, error: { kind, message: `${base} ${unreachableHint(connection)}` } };
  }
}

async function fetchModels(connectionId: string, refresh: boolean): Promise<ModelListResponse> {
  const res = await api.api.connections[":id"].models.$get({
    param: { id: connectionId },
    query: refresh ? { refresh: "1" } : {},
  });
  if (!res.ok) throw new Error(`Loading models failed (${res.status}).`);
  return res.json();
}

/** A connection's models from the server's 24 h cache, with a manual refresh. */
export function useModels(connectionId: string | null) {
  const queryClient = useQueryClient();
  const connection = useConnections().data?.find((c) => c.id === connectionId);
  const browser = connection?.transport === "browser" ? connection : null;
  const load = (refresh: boolean) =>
    browser ? listFromBrowser(browser) : fetchModels(connectionId as string, refresh);
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery({
    queryKey: modelsKey(connectionId ?? "none"),
    queryFn: () => load(false),
    // Wait for the connection, so a browser-direct one is never sent to the server path.
    enabled: connectionId !== null && connection !== undefined,
    staleTime: 5 * 60 * 1000,
  });
  const refresh = async () => {
    if (!connectionId) return;
    setRefreshing(true);
    try {
      queryClient.setQueryData(modelsKey(connectionId), await load(true));
    } finally {
      setRefreshing(false);
    }
  };
  return { ...query, refresh, refreshing };
}

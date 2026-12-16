import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ModelListResponse } from "../../../shared/validators/models";
import { api } from "../../lib/api";

export const modelsKey = (connectionId: string) => ["models", connectionId] as const;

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
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery({
    queryKey: modelsKey(connectionId ?? "none"),
    queryFn: () => fetchModels(connectionId as string, false),
    enabled: connectionId !== null,
    staleTime: 5 * 60 * 1000,
  });
  const refresh = async () => {
    if (!connectionId) return;
    setRefreshing(true);
    try {
      queryClient.setQueryData(modelsKey(connectionId), await fetchModels(connectionId, true));
    } finally {
      setRefreshing(false);
    }
  };
  return { ...query, refresh, refreshing };
}

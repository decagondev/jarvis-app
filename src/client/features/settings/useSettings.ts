import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";
import { api } from "../../lib/api";

export const SETTINGS_KEY = ["settings"] as const;

export function useSettings() {
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async (): Promise<Settings> => {
      const res = await api.api.settings.$get();
      return res.ok ? res.json() : DEFAULT_SETTINGS;
    },
  });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (next: Settings) => {
      const res = await api.api.settings.$put({ json: next });
      if (!res.ok) throw new Error(`Saving settings failed (${res.status})`);
      return res.json();
    },
    onMutate: (next) => queryClient.setQueryData(SETTINGS_KEY, next),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });
}

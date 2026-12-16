import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_SETTINGS, type Settings, type SettingsUpdate } from "../../../shared/validators/settings";
import { api } from "../../lib/api";

export const SETTINGS_KEY = ["settings"] as const;
/** Every settings save carries this key, so a turn can wait for one in flight (BUG-031). */
export const SAVE_SETTINGS_KEY = ["settings", "save"] as const;

export const settingsQuery = queryOptions({
  queryKey: SETTINGS_KEY,
  queryFn: async (): Promise<Settings> => {
    const res = await api.api.settings.$get();
    return res.ok ? res.json() : DEFAULT_SETTINGS;
  },
});

export function useSettings() {
  return useQuery(settingsQuery);
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: SAVE_SETTINGS_KEY,
    mutationFn: async (next: SettingsUpdate): Promise<Settings> => {
      const res = await api.api.settings.$put({ json: next });
      if (!res.ok) throw new Error(`Saving settings failed (${res.status})`);
      return res.json();
    },
    // Optimistic update with rollback: a failed save restores what the server still holds.
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: SETTINGS_KEY });
      const previous = queryClient.getQueryData<Settings>(SETTINGS_KEY);
      queryClient.setQueryData(SETTINGS_KEY, { ...DEFAULT_SETTINGS, ...previous, ...next });
      return { previous };
    },
    onError: (_error, _next, context) => {
      if (context?.previous) queryClient.setQueryData(SETTINGS_KEY, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });
}

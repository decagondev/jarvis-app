import { useQuery } from "@tanstack/react-query";
import type { UsageSummary } from "../../../shared/usage/summary";
import { pageTimeZone } from "../../lib/browser-chat";

export type UsageView = UsageSummary & { days: number; timeZone: string; pricesAsOf: string; truncated: boolean };

export const usageKey = (days: number) => ["usage", days] as const;

export function useUsage(days: number) {
  return useQuery({
    queryKey: usageKey(days),
    queryFn: async (): Promise<UsageView> => {
      const q = new URLSearchParams({ days: String(days), timeZone: pageTimeZone() });
      const res = await fetch(`/api/usage?${q}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error(`Loading usage failed (${res.status}).`);
      return res.json();
    },
  });
}

export const exportUrl = (days: number) => `/api/usage/export?days=${days}`;

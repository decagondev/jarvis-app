import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConversationDetail, ConversationSummary } from "../../../shared/validators/conversations";
import { api } from "../../lib/api";

export const CONVERSATIONS_KEY = ["conversations"] as const;

/** Loads one conversation with its messages; `null` when it does not exist (or is not the caller's). */
export async function fetchConversation(id: string): Promise<ConversationDetail | null> {
  const res = await api.api.conversations[":id"].$get({ param: { id } });
  if (res.ok) return (await res.json()) as ConversationDetail;
  if (res.status === 404) return null;
  throw new Error(`Loading the conversation failed (${(res as Response).status}).`);
}

export function useConversations(q: string) {
  return useQuery({
    queryKey: [...CONVERSATIONS_KEY, "list", q],
    queryFn: async (): Promise<ConversationSummary[]> => {
      const res = await api.api.conversations.$get({ query: q ? { q } : {} });
      if (!res.ok) throw new Error(`Loading conversations failed (${res.status}).`);
      return res.json();
    },
    placeholderData: (previous) => previous,
  });
}

export function useRenameConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) => {
      const res = await api.api.conversations[":id"].$patch({ param: { id }, json: { title } });
      if (!res.ok)
        throw new Error(
          res.status === 400
            ? "Give the conversation a title under 120 characters."
            : `Renaming failed (${res.status}).`,
        );
      return res.json();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }),
  });
}

/** Pins a conversation to the top of the list, or unpins it (S45); the list updates straight away. */
export function usePinConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pinned }: { id: string; pinned: boolean }) => {
      const res = await api.api.conversations[":id"].$patch({ param: { id }, json: { pinned } });
      if (!res.ok) throw new Error(`${pinned ? "Pinning" : "Unpinning"} failed (${res.status}).`);
      return res.json();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }),
  });
}

/** Where a conversation's export downloads from (S45). */
export const exportUrl = (id: string, format: "md" | "json") =>
  `/api/conversations/${encodeURIComponent(id)}/export?format=${format}`;

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.api.conversations[":id"].$delete({ param: { id } });
      const status = (res as Response).status;
      if (!res.ok && status !== 404) throw new Error(`Deleting failed (${status}).`);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }),
  });
}

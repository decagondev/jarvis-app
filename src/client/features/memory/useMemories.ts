import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MemoryView } from "../../../shared/validators/memories";
import { ApiError } from "../providers/useConnections";

export const MEMORIES_KEY = ["memories"] as const;

const send = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function failure(res: Response, action: string): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (body.error === "invalid_input" && body.message) throw new ApiError(body.message, "content");
  throw new ApiError(`${action} failed (${res.status}).`);
}

/** Everything Jarvis remembers about the user, across assistants (S24). */
export function useMemories() {
  return useQuery({
    queryKey: MEMORIES_KEY,
    queryFn: async (): Promise<MemoryView[]> => {
      const res = await send("/api/memories", "GET");
      if (!res.ok) return failure(res, "Loading memories");
      return ((await res.json()) as { memories: MemoryView[] }).memories;
    },
  });
}

export function useMemoryMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: MEMORIES_KEY });
  return {
    update: useMutation({
      mutationFn: async ({ id, content }: { id: string; content: string }) => {
        const res = await send(`/api/memories/${encodeURIComponent(id)}`, "PATCH", { content });
        if (!res.ok) return failure(res, "Saving the memory");
        return (await res.json()) as MemoryView;
      },
      onSettled: refresh,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const res = await send(`/api/memories/${encodeURIComponent(id)}`, "DELETE");
        if (!res.ok && res.status !== 404) return failure(res, "Deleting the memory");
      },
      onSettled: refresh,
    }),
    clear: useMutation({
      mutationFn: async () => {
        const res = await send("/api/memories", "DELETE");
        if (!res.ok) return failure(res, "Clearing memories");
        return ((await res.json()) as { deleted: number }).deleted;
      },
      onSettled: refresh,
    }),
  };
}

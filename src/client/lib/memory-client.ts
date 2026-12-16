import type { FetchLike } from "../../shared/llm/http/url";
import { type Memory, MemoryLimitError, type MemoryStore } from "../../shared/ports/memory";

/**
 * The memory store a browser-direct turn's tools use (S24): the same remember, recall and forget tools as the
 * Worker, over `/api/memories/scope`. The server works out the scope from the assistant, which must be the caller's.
 */
export function httpMemoryStore(assistantId: string | undefined, fetchImpl: FetchLike): MemoryStore {
  const query = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ ...(assistantId ? { assistantId } : {}), ...extra });
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const failed = (res: Response) => new Error(`Memory request failed (${res.status}).`);
  const read = async (extra: Record<string, string>) => {
    const res = await fetchImpl(`/api/memories/scope${query(extra)}`, { method: "GET" });
    if (!res.ok) throw failed(res);
    return ((await res.json()) as { memories: Memory[] }).memories;
  };
  return {
    list: () => read({}),
    search: (q, limit) => read({ q, limit: String(limit) }),
    async add(content) {
      const res = await fetchImpl(`/api/memories/scope${query()}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (res.status === 409) throw new MemoryLimitError("Memory is full.");
      if (!res.ok) throw failed(res);
      return (await res.json()) as Memory;
    },
    async remove(id) {
      const res = await fetchImpl(`/api/memories/scope/${encodeURIComponent(id)}${query()}`, { method: "DELETE" });
      if (res.status === 404) return false;
      if (!res.ok) throw failed(res);
      return true;
    },
  };
}

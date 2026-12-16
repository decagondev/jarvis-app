// Long-term memory (S24). One store per user and memory scope: the Worker's is backed by D1, the page's calls the
// API (for browser-direct turns), and both are used by the same remember, recall and forget tools.
export type Memory = { id: string; content: string; createdAt: number; updatedAt: number };

export const MAX_MEMORY_CHARS = 500;
export const MAX_MEMORIES = 500;

export class MemoryLimitError extends Error {}

export interface MemoryStore {
  /** The scope's memories, newest first. */
  list(): Promise<Memory[]>;
  /** The memories most relevant to `query`, best first. */
  search(query: string, limit: number): Promise<Memory[]>;
  /** Saves a fact; throws MemoryLimitError when the user already has MAX_MEMORIES. */
  add(content: string): Promise<Memory>;
  /** Deletes one of the scope's memories; false when it isn't there. */
  remove(id: string): Promise<boolean>;
}

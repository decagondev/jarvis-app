import { z } from "zod";
import { MAX_MEMORY_CHARS } from "../ports/memory";

export const memoryContentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "A memory can't be empty")
    .max(MAX_MEMORY_CHARS, `Keep a memory under ${MAX_MEMORY_CHARS} characters`),
});

/** Which assistant's memory a page-side tool call uses; the server works out the scope from it. */
export const memoryScopeQuery = z.object({ assistantId: z.string().min(1).max(100).optional() });

export type MemoryView = {
  id: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  assistantId: string | null;
};

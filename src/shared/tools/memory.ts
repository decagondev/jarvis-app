import { z } from "zod";
import { RECALL_LIMIT } from "../memory/relevance";
import { MAX_MEMORY_CHARS, MemoryLimitError } from "../ports/memory";
import type { Tool, ToolContext } from "../ports/tools";

const store = (ctx: ToolContext) => {
  if (!ctx.memory) throw new Error("Memory isn't available for this conversation.");
  return ctx.memory;
};

/** Nothing is remembered unless the model calls this, and every save shows in the transcript (S24). */
export const rememberTool: Tool<z.ZodObject<{ fact: z.ZodString }>> = {
  name: "remember",
  label: "Remember",
  description:
    "Save a fact about the user for future conversations, only when they ask you to remember something or clearly share a lasting preference. Write it as a short third-person statement, for example: Prefers tea to coffee.",
  schema: z.object({
    fact: z.string().trim().min(1).max(MAX_MEMORY_CHARS).describe("The fact, in one short sentence"),
  }),
  runs: "server",
  async execute({ fact }, ctx) {
    try {
      const m = await store(ctx).add(fact);
      return { content: `Saved as memory ${m.id}.`, summary: fact };
    } catch (err) {
      if (err instanceof MemoryLimitError) throw new Error("Memory is full. The user can delete memories in Settings.");
      throw err;
    }
  },
};

export const recallTool: Tool<z.ZodObject<{ query: z.ZodString }>> = {
  name: "recall",
  label: "Recall",
  description: "Search the facts saved about the user. Returns matching memories with their ids.",
  schema: z.object({ query: z.string().trim().min(1).max(200).describe("Words to look for") }),
  runs: "server",
  async execute({ query }, ctx) {
    const found = await store(ctx).search(query, RECALL_LIMIT);
    return {
      content: found.length ? found.map((m) => `[${m.id}] ${m.content}`).join("\n") : "No matching memories.",
      summary: found.length
        ? `Found ${found.length} ${found.length === 1 ? "memory" : "memories"} for “${query}”`
        : `Nothing saved about “${query}”`,
    };
  },
};

export const forgetTool: Tool<z.ZodObject<{ id: z.ZodString }>> = {
  name: "forget",
  label: "Forget",
  description:
    "Delete a saved memory by its id (from recall or the memories you were given), when the user asks you to forget it.",
  schema: z.object({ id: z.string().trim().min(1).max(100).describe("The memory's id") }),
  runs: "server",
  async execute({ id }, ctx) {
    if (!(await store(ctx).remove(id))) throw new Error(`There is no memory ${id}.`);
    return { content: `Memory ${id} deleted.`, summary: `Forgot memory ${id}` };
  },
};

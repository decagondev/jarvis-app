import type { ChatMessage } from "../ports/chat";
import type { ContextBudget, ContextStrategy } from "../ports/context";

/** Rough token estimate (about four characters per token, plus per-message overhead). Pure and cheap. */
export const estimateTokens = (m: ChatMessage) => Math.ceil(m.content.length / 4) + 4;

export const DEFAULT_CONTEXT_WINDOW = 16_000;

/**
 * Keeps the most recent messages that fit the budget, always including the latest user message and
 * never starting the window on an assistant reply (some providers require a user turn first).
 */
export const recentMessagesStrategy: ContextStrategy = {
  select(history: ChatMessage[], budget: ContextBudget): ChatMessage[] {
    const limit = Math.max(1, budget.contextWindowTokens - budget.reserveTokens);
    const kept: ChatMessage[] = [];
    let used = 0;
    for (let i = history.length - 1; i >= 0; i--) {
      const cost = estimateTokens(history[i]);
      if (kept.length > 0 && used + cost > limit) break;
      kept.unshift(history[i]);
      used += cost;
    }
    while (kept.length > 1 && kept[0].role !== "user") kept.shift();
    return kept;
  },
};

/** A title from the first message: its first line, cut at a word boundary to about 60 characters. */
export function titleFrom(text: string, max = 60): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return "New conversation";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

/** Room to leave in the window: the reply plus the system prompt (about four characters per token). */
export const replyReserve = (maxTokens: number, system: string) => maxTokens + Math.ceil(system.length / 4);

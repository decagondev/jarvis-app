import type { ChatMessage } from "./chat";

/** How much history a turn may send: the model's context window less room for the reply. */
export type ContextBudget = { contextWindowTokens: number; reserveTokens: number };

/** Chooses which stored messages go to the model for a turn (ARCHITECTURE.md §5). */
export interface ContextStrategy {
  select(history: ChatMessage[], budget: ContextBudget): ChatMessage[];
}

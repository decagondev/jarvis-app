import { FRIENDLY_ERRORS, type ProviderError, type ProviderErrorKind } from "../errors";
import type { ChatEvent, ChatModel } from "../ports/chat";

/** Failures worth trying another model for: the provider is busy, broken or unreachable, not the request. */
export const FALLBACK_KINDS: readonly ProviderErrorKind[] = ["rate_limit", "upstream", "network"];

export type FallbackCandidate = { chat: ChatModel; model: string };

/**
 * A chat model that tries its candidates in order (S27): when one fails with a rate limit, an upstream error
 * or a network error before its first output, the next one gets the same request. Once a candidate has produced
 * anything, the turn stays with it (later tool rounds included), so a reply is never stitched from two models.
 * The last candidate's failure is the turn's failure. `current()` is the candidate that answered.
 */
export function fallbackChatModel<C extends FallbackCandidate>(
  candidates: readonly C[],
  onSwitch: (from: C, to: C, error: ProviderError) => void = () => {},
): ChatModel & { current(): C } {
  if (!candidates.length) throw new Error("A fallback chain needs at least one model");
  let active = 0;
  let committed = false;
  return {
    current: () => candidates[active],
    async *stream(request, signal) {
      for (let i = active; i < candidates.length; i++) {
        const candidate = candidates[i];
        const events = candidate.chat.stream({ ...request, model: candidate.model }, signal)[Symbol.asyncIterator]();
        let first: IteratorResult<ChatEvent>;
        try {
          first = await events.next();
        } catch {
          // Adapters shouldn't throw, but a broken one counts as unreachable.
          first = {
            done: false,
            value: { type: "error", error: { kind: "network", message: FRIENDLY_ERRORS.network } },
          };
        }
        const next = candidates[i + 1];
        if (
          !committed &&
          next &&
          !signal.aborted &&
          !first.done &&
          first.value.type === "error" &&
          FALLBACK_KINDS.includes(first.value.error.kind)
        ) {
          onSwitch(candidate, next, first.value.error);
          active = i + 1;
          continue;
        }
        active = i;
        committed = true;
        if (first.done) return;
        yield first.value;
        while (true) {
          const step = await events.next();
          if (step.done) return;
          yield step.value;
        }
      }
    },
  };
}

# ADR-0007: Long-Term Memory as Explicit Facts with Keyword Recall

- **Status:** Accepted
- **Date:** 2026-12-16

## Context
S24 gives Jarvis a long-term memory: facts the user asks it to keep ("remember that I take my coffee black") that carry into later conversations. Three questions had to be settled:

1. **What gets saved.** Silently extracting "facts" from every conversation is convenient, but the user can't see or predict what was kept. It also turns any text a model reads into a way to plant memories.
2. **How memories are found for a turn.** The options were vector search (Cloudflare Vectorize with an embedding model), D1 full-text search, or keyword ranking in the Worker.
3. **Who sees what.** Assistants (S22) can have different jobs, and a user may not want their diary assistant's notes in their coding assistant.

## Decision
- **Only explicit saves.** A memory is written only by the `remember` tool, which the model calls when the user asks, or by the user editing in Settings → Memory. Every save shows in the conversation as a tool chip ("Remember: …"). Nothing is saved in the background.
- **Keyword recall in the Worker.** A user holds at most 500 memories of at most 500 characters each. A turn includes every memory in scope when there are 8 or fewer; otherwise the 8 that share the most words with the user's last message (stop words dropped, ties broken by most recent). The `recall` tool searches the same way on demand. At this size a scan and rank in the Worker costs well under a millisecond and needs no index, no embedding calls and no second datastore.
- **Memories are data, not instructions.** They go into the system prompt under a heading that says they are facts the user told Jarvis, not instructions, each with its id in brackets so the `forget` tool can delete it.
- **Scopes.** Each assistant has a memory setting: *shared* (the default; it reads and writes the user's shared memories) or *own* (memories kept apart under that assistant). Every query filters on the user and the scope. A scope always comes from an assistant the caller owns, never from the request. Deleting an assistant deletes its own memories (FK cascade); deleting the user deletes them all.
- **The same port both ways.** `MemoryStore` in `src/shared/ports/memory.ts` has a D1 implementation for Worker turns and an HTTP implementation (`/api/memories/scope`) for browser-direct turns, so the memory tools run unchanged in both.

## Consequences
- **Positive:** The user can see, edit and delete everything Jarvis remembers. A planted instruction can't become a memory without a visible tool call. There's no new infrastructure or per-turn embedding cost, and the same tests cover both turn paths.
- **Negative:** Recall is literal: "beverage" won't find "coffee". With more than 8 memories, a relevant fact that shares no words with the message is left out unless the model calls `recall`.
- **Later:** If memories grow past a few hundred, or literal matching misses too often, add Vectorize behind the same `MemoryStore.search`, with embeddings written on save. No callers change.

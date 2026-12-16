import { personaOf } from "../../../shared/assistant/overlay";
import { memoriesForTurn, withMemories } from "../../../shared/memory/relevance";
import type { ChatMessage } from "../../../shared/ports/chat";
import type { Db } from "../../types";
import type { AssistantRow } from "../assistants/assistants.repo";
import { memoryStore, scopeOf } from "./memories.repo";

/**
 * A turn's persona with its memories (S24): the assistant's instructions, then the memories in its scope that are
 * relevant to the user's last message. Returns the scope's store for the memory tools.
 */
export async function personaWithMemory(db: Db, userId: string, assistant: AssistantRow, history: ChatMessage[]) {
  const memory = memoryStore(db, userId, scopeOf(assistant));
  const persona = personaOf(assistant);
  const last = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  const remembered = memoriesForTurn(await memory.list(), last);
  return {
    persona: { ...persona, system: withMemories(persona.system, remembered) },
    memory,
    remembered: remembered.length,
  };
}

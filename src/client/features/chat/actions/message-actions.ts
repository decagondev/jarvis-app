import type { ConversationDetail, ReplyVersion } from "../../../../shared/validators/conversations";
import { api } from "../../../lib/api";
import type { ChatMessageView } from "../useChat";

// Message actions (S46), loaded the first time one is used: matching what's on screen to what's stored, and
// switching between the versions of a regenerated reply.

/**
 * The stored id of each message on screen, matched in order by role. Messages the server never kept (a reply
 * that failed before any text) have none. Versions come along for the replies that have them.
 */
export function matchStored(
  shown: ChatMessageView[],
  stored: ConversationDetail["messages"],
): Map<string, { id: string; versions?: ReplyVersion[] }> {
  const found = new Map<string, { id: string; versions?: ReplyVersion[] }>();
  let j = 0;
  for (const m of shown) {
    const s = stored[j];
    if (!s) break;
    if (s.role !== m.role) continue;
    found.set(m.id, { id: s.id, ...(s.versions ? { versions: s.versions } : {}) });
    j++;
  }
  return found;
}

/** Shows another version of a reply; resolves with false when the server refused. */
export async function showVersion(conversationId: string, versionId: string): Promise<boolean> {
  const res = await api.api.conversations[":id"].messages[":messageId"].active.$put({
    param: { id: conversationId, messageId: versionId },
  });
  return res.ok;
}

import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { Db } from "../../types";
import { conversationsRepo } from "../conversations/conversations.repo";
import { assistantsRepo } from "./assistants.repo";
import { settingsFor } from "./assistants.service";

/**
 * The assistant a turn runs with (S22): an existing conversation keeps the one it was started with (or the
 * active one, if that was deleted); a new one uses `assistantId` if the caller owns it, else the active one.
 * A regenerated reply may name another assistant (S46) without changing the conversation's.
 * `null` when the caller named an assistant that isn't theirs.
 */
export async function turnAssistant(
  db: Db,
  userId: string,
  body: Pick<ChatRequestBody, "conversationId" | "assistantId" | "regenerate">,
) {
  if (body.assistantId && (!body.conversationId || body.regenerate)) {
    if (!(await assistantsRepo(db).get(userId, body.assistantId))) return null;
    return settingsFor(db, userId, body.assistantId);
  }
  let recorded: string | null = null;
  if (body.conversationId) {
    recorded = (await conversationsRepo(db).get(userId, body.conversationId))?.assistantId ?? null;
  }
  return settingsFor(db, userId, recorded);
}

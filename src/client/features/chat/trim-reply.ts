import { api } from "../../lib/api";

/** Asks the server to keep only `content` of the conversation's last reply; resolves with the response status. */
export type SendTrim = (conversationId: string, content: string) => Promise<{ status: number; error?: string }>;

const sendTrim: SendTrim = async (conversationId, content) => {
  const res = await api.api.conversations[":id"]["last-reply"].$patch({
    param: { id: conversationId },
    json: { content },
  });
  if (res.ok) return { status: res.status };
  const body = (await (res as Response).json().catch(() => ({}))) as { error?: string };
  return { status: res.status, error: body.error };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Barge-in (S20): saves an interrupted reply as only what Jarvis had said. The reply may still be being saved
 * when the user interrupts (the server saves a stopped reply as it winds down), so `no_reply` is retried a few
 * times. Resolves true once saved; false if it couldn't be (the full reply stays saved as partial).
 */
export async function trimLastReply(
  conversationId: string,
  content: string,
  opts: { send?: SendTrim; attempts?: number; delayMs?: number; wait?: (ms: number) => Promise<unknown> } = {},
): Promise<boolean> {
  const { send = sendTrim, attempts = 8, delayMs = 250, wait = sleep } = opts;
  if (!content.trim()) return false;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await send(conversationId, content);
      if (res.status === 200) return true;
      if (res.error !== "no_reply") return false;
    } catch {
      // offline for a moment: try again
    }
    if (i < attempts - 1) await wait(delayMs);
  }
  return false;
}

export type TrimReplyFn = typeof trimLastReply;

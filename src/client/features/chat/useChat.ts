import { useCallback, useRef, useState } from "react";
import { FRIENDLY_ERRORS, type ProviderErrorKind } from "../../../shared/errors";
import type { ChatStreamEvent } from "../../../shared/validators/chat";
import { ChatStartFailure, streamChat } from "../../lib/chat-client";

export type ChatTurnStatus = "streaming" | "done" | "stopped" | "error";

export type ChatMessageView =
  | { id: string; role: "user"; content: string }
  | {
      id: string;
      role: "assistant";
      content: string;
      status: ChatTurnStatus;
      error?: { kind: ProviderErrorKind | "start"; message: string; code?: string };
      meta?: Extract<ChatStreamEvent, { event: "meta" }>["data"];
      ttftMs?: number | null;
    };

let seq = 0;
const nextId = () => `m${++seq}`;

export type StreamFn = typeof streamChat;

/** In-memory chat state with streaming, stop and retry. Persistence arrives in S11. */
export function useChat(stream: StreamFn = streamChat) {
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const controller = useRef<AbortController | null>(null);
  const streaming = messages.some((m) => m.role === "assistant" && m.status === "streaming");

  const patch = useCallback(
    (id: string, update: (m: Extract<ChatMessageView, { role: "assistant" }>) => Partial<ChatMessageView>) => {
      setMessages((all) =>
        all.map((m) => (m.id === id && m.role === "assistant" ? ({ ...m, ...update(m) } as ChatMessageView) : m)),
      );
    },
    [],
  );

  const run = useCallback(
    async (history: ChatMessageView[]) => {
      const assistantId = nextId();
      setMessages([...history, { id: assistantId, role: "assistant", content: "", status: "streaming" }]);
      const ac = new AbortController();
      controller.current = ac;
      const body = {
        messages: history
          .filter((m) => m.content.trim() && (m.role === "user" || m.status === "done" || m.status === "stopped"))
          .map((m) => ({ role: m.role, content: m.content })),
      };
      try {
        for await (const ev of stream(body, ac.signal)) {
          if (ev.event === "meta") patch(assistantId, () => ({ meta: ev.data }));
          else if (ev.event === "delta") patch(assistantId, (m) => ({ content: m.content + ev.data.text }));
          else if (ev.event === "done") {
            patch(assistantId, () => ({
              status: ev.data.finishReason === "aborted" ? "stopped" : "done",
              ttftMs: ev.data.ttftMs,
            }));
          } else if (ev.event === "error") {
            patch(assistantId, () => ({
              status: "error",
              error: { kind: ev.data.kind, message: FRIENDLY_ERRORS[ev.data.kind] ?? ev.data.message },
            }));
          }
        }
        patch(assistantId, (m) => (m.status === "streaming" ? { status: ac.signal.aborted ? "stopped" : "done" } : {}));
      } catch (err) {
        if (ac.signal.aborted) {
          patch(assistantId, () => ({ status: "stopped" }));
        } else if (err instanceof ChatStartFailure) {
          patch(assistantId, () => ({
            status: "error",
            error: { kind: "start", code: err.code, message: err.message },
          }));
        } else {
          patch(assistantId, () => ({ status: "error", error: { kind: "network", message: FRIENDLY_ERRORS.network } }));
        }
      } finally {
        if (controller.current === ac) controller.current = null;
      }
    },
    [patch, stream],
  );

  const send = useCallback(
    (text: string) => {
      const content = text.trim();
      if (!content || streaming) return;
      void run([...messages, { id: nextId(), role: "user", content }]);
    },
    [messages, run, streaming],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  /** Re-asks the last user message, replacing the last reply. */
  const retry = useCallback(() => {
    if (streaming) return;
    let lastUser = -1;
    messages.forEach((m, i) => {
      if (m.role === "user") lastUser = i;
    });
    if (lastUser >= 0) void run(messages.slice(0, lastUser + 1));
  }, [messages, run, streaming]);

  return { messages, streaming, send, stop, retry };
}

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AttachmentInput } from "../../../shared/attachments/attachments";
import { FRIENDLY_ERRORS, type ProviderErrorKind } from "../../../shared/errors";
import type { ToolRun } from "../../../shared/ports/tools";
import type { ChatRequestBody } from "../../../shared/validators/chat";
import type { ReplyVersion, StoredMessage } from "../../../shared/validators/conversations";
import { ChatStartFailure, streamChat } from "../../lib/chat-client";
import { navigate } from "../../lib/router";
import { CONVERSATIONS_KEY, fetchConversation } from "../conversations/useConversations";
import { type TrimReplyFn, trimLastReply } from "./trim-reply";

export type ChatTurnStatus = "streaming" | "done" | "stopped" | "error";

/** An attachment on a message in the transcript (S44). */
export type AttachmentView = { key: string; kind: "image" | "text"; name: string; src?: string };

/** Images and files to send with a message, with their local previews (S44). */
export type SendAttachment = { key: string; input: AttachmentInput; preview?: string };

export type ChatMessageView =
  | {
      id: string;
      role: "user";
      content: string;
      saved?: boolean;
      /** The stored message's id, once known (S46). */
      serverId?: string;
      /** What was attached (S44): a local preview until saved, then the stored attachment. */
      attachments?: AttachmentView[];
      /** The attachments as sent, kept to send again if the message never reached the server. */
      inputs?: AttachmentInput[];
    }
  | {
      id: string;
      role: "assistant";
      content: string;
      status: ChatTurnStatus;
      error?: { kind: ProviderErrorKind | "start"; message: string; code?: string };
      meta?: { model: string; connectionLabel?: string };
      /** S27: why a fallback answered instead of the assistant's own model. */
      fallback?: string;
      ttftMs?: number | null;
      /** Tools the reply used (S23). */
      tools?: ToolRun[];
      /** The stored reply's id, once known, and every version of it when it was regenerated (S46). */
      serverId?: string;
      versions?: ReplyVersion[];
    };

/** Regenerating with another model or assistant (S46). */
export type RegenerateOptions = TurnOptions & { connectionId?: string; model?: string; assistantId?: string };

/** How the page says why a fallback answered (S27). */
const FALLBACK_REASONS: Partial<Record<ProviderErrorKind, string>> = {
  rate_limit: "was rate limited",
  upstream: "had a problem",
  network: "couldn't be reached",
};

let seq = 0;
const nextId = () => `m${++seq}`;

export type StreamFn = typeof streamChat;
export type LoadFn = typeof fetchConversation;

export const fromStored = (m: StoredMessage): ChatMessageView =>
  m.role === "user"
    ? {
        id: m.id,
        role: "user",
        content: m.content,
        saved: true,
        serverId: m.id,
        ...(m.attachments?.length
          ? {
              attachments: m.attachments.map((a) => ({
                key: a.id,
                kind: a.kind,
                name: a.name,
                src: `/api/attachments/${encodeURIComponent(a.id)}`,
              })),
            }
          : {}),
      }
    : {
        id: m.id,
        role: "assistant",
        content: m.content,
        status: m.partial ? "stopped" : "done",
        meta: m.modelId ? { model: m.modelId } : undefined,
        ttftMs: m.ttftMs,
        serverId: m.id,
        ...(m.tools?.length ? { tools: m.tools } : {}),
        ...(m.versions ? { versions: m.versions } : {}),
      };

/**
 * The conversation at `conversationId` (null = a new one): loads saved messages, streams turns, stops
 * and retries. The server owns history; the first turn of a new conversation moves the URL to `/c/:id`
 * without reloading it.
 */
export type TurnOptions = { spoken?: boolean; attachments?: SendAttachment[] };
const spokenFlag = (opts: TurnOptions) => (opts.spoken ? { spoken: true as const } : {});

export function useChat(
  conversationId: string | null,
  stream: StreamFn = streamChat,
  load: LoadFn = fetchConversation,
  trim: TrimReplyFn = trimLastReply,
  /** Carries out a client tool (a timer) as its call arrives (S23); never for saved replies. */
  onTool?: (run: ToolRun) => void,
) {
  const qc = useQueryClient();
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "loading" | "missing" | "failed">("ready");
  const controller = useRef<AbortController | null>(null);
  const toolHandler = useRef(onTool);
  toolHandler.current = onTool;
  // Set before navigating to a conversation this hook just created, so the route change adopts it.
  const adopted = useRef<string | null>(null);
  const streaming = messages.some((m) => m.role === "assistant" && m.status === "streaming");
  const latest = useRef({ messages, current });
  // Set below; a ref so a turn that finishes can call the latest one.
  const refreshing = useRef<() => Promise<unknown>>(async () => undefined);
  latest.current = { messages, current };

  // Follow the route: a different conversation (or a new one) replaces what is on screen. A route
  // change to the conversation this hook just created is adopted as is.
  useEffect(() => {
    if (conversationId && conversationId === adopted.current) return;
    controller.current?.abort();
    adopted.current = null;
    setCurrent(conversationId);
    setMessages([]);
    if (!conversationId) {
      setState("ready");
      return;
    }
    let live = true;
    setState("loading");
    load(conversationId).then(
      (detail) => {
        if (!live) return;
        if (!detail) return setState("missing");
        setMessages(detail.messages.map(fromStored));
        setState("ready");
      },
      () => live && setState("failed"),
    );
    return () => {
      live = false;
    };
  }, [conversationId, load]);

  const patch = useCallback(
    (id: string, update: (m: Extract<ChatMessageView, { role: "assistant" }>) => Partial<ChatMessageView>) => {
      setMessages((all) =>
        all.map((m) => (m.id === id && m.role === "assistant" ? ({ ...m, ...update(m) } as ChatMessageView) : m)),
      );
    },
    [],
  );

  const run = useCallback(
    async (history: ChatMessageView[], body: ChatRequestBody, userId?: string) => {
      const assistantId = nextId();
      setMessages([...history, { id: assistantId, role: "assistant", content: "", status: "streaming" }]);
      const ac = new AbortController();
      controller.current = ac;
      try {
        for await (const ev of stream(body, ac.signal)) {
          if (ac.signal.aborted) break; // stopped or interrupted: nothing more is shown
          if (ev.event === "meta") {
            patch(assistantId, () => ({ meta: { model: ev.data.model, connectionLabel: ev.data.connectionLabel } }));
            // The server has saved the user's message: a retry now regenerates rather than resending.
            if (userId) setMessages((all) => all.map((m) => (m.id === userId ? { ...m, saved: true } : m)));
            if (!body.conversationId) {
              adopted.current = ev.data.conversationId;
              setCurrent(ev.data.conversationId);
              navigate(`/c/${ev.data.conversationId}`, { replace: true });
            }
            void qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
          } else if (ev.event === "fallback") {
            const { from, to, reason } = ev.data;
            patch(assistantId, () => ({
              meta: { model: to.model, connectionLabel: to.connectionLabel },
              fallback: `${from.model} on ${from.connectionLabel} ${FALLBACK_REASONS[reason] ?? "failed"}, so ${to.model} answered`,
            }));
          } else if (ev.event === "delta") patch(assistantId, (m) => ({ content: m.content + ev.data.text }));
          else if (ev.event === "tool") {
            const run = ev.data;
            patch(assistantId, (m) => ({ tools: [...(m.tools ?? []), run] }));
            if (run.runs === "client") toolHandler.current?.(run); // the timers check it is a valid, successful call
          } else if (ev.event === "done") {
            patch(assistantId, () => ({
              status: ev.data.finishReason === "aborted" ? "stopped" : "done",
              ttftMs: ev.data.ttftMs,
            }));
          } else if (ev.event === "error") {
            patch(assistantId, () => ({
              status: "error",
              error: {
                kind: ev.data.kind,
                message: [FRIENDLY_ERRORS[ev.data.kind] ?? ev.data.message, ev.data.hint].filter(Boolean).join(" "),
              },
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
        void qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
        // A regenerated reply has versions now (S46): fetch them, and the stored ids of what's on screen.
        if (body.regenerate && !ac.signal.aborted) void refreshing.current();
      }
    },
    [patch, stream, qc],
  );

  /**
   * Brings in the stored ids of the messages on screen and the versions of each reply (S46), matched in
   * order. Returns the messages as updated; unchanged if the conversation can't be loaded.
   */
  const refresh = useCallback(async (): Promise<ChatMessageView[]> => {
    const { messages: shown, current: id } = latest.current;
    if (!id) return shown;
    const [detail, { matchStored }] = await Promise.all([
      load(id).catch(() => null),
      import("./actions/message-actions"),
    ]);
    if (!detail || latest.current.current !== id) return latest.current.messages;
    const merge = (list: ChatMessageView[]) => {
      const found = matchStored(list, detail.messages);
      return list.map((m): ChatMessageView => {
        const s = found.get(m.id);
        if (!s) return m;
        if (m.role === "user") return { ...m, serverId: s.id, saved: true };
        return { ...m, serverId: s.id, versions: s.versions };
      });
    };
    // Merged into the state as it is now, not a copy from before the last render: a reply that just
    // finished streaming may not have been rendered yet.
    setMessages(merge);
    return merge(latest.current.messages);
  }, [load]);
  refreshing.current = refresh;

  /** Sends a message; `spoken` says the reply will be read aloud, so it is written for the ear (S40). */
  const send = useCallback(
    (text: string, opts: TurnOptions = {}) => {
      const content = text.trim();
      if (!content || streaming || state !== "ready") return;
      const inputs = opts.attachments?.map((a) => a.input) ?? [];
      const user: ChatMessageView = {
        id: nextId(),
        role: "user",
        content,
        ...(inputs.length
          ? {
              inputs,
              attachments: (opts.attachments ?? []).map((a) => ({
                key: a.key,
                kind: a.input.kind,
                name: a.input.name,
                src: a.preview,
              })),
            }
          : {}),
      };
      void run(
        [...messages, user],
        {
          conversationId: current ?? undefined,
          content,
          ...spokenFlag(opts),
          ...(inputs.length ? { attachments: inputs } : {}),
        },
        user.id,
      );
    },
    [messages, run, streaming, state, current],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  /**
   * Barge-in (S20): the user talked over reply `id` after its first `spokenChars` characters were said. Stops
   * the reply if it is still coming, keeps only what was said (on screen and in history) and marks it stopped.
   */
  const interrupt = useCallback(
    (id: string, spokenChars: number) => {
      controller.current?.abort();
      const { messages: all, current: conversation } = latest.current;
      const reply = all.find((m) => m.id === id);
      if (reply?.role !== "assistant") return;
      const keep = reply.content.slice(0, spokenChars).trimEnd();
      if (!keep.trim()) return patch(id, () => ({ status: "stopped" }));
      patch(id, () => ({ content: keep, status: "stopped" }));
      if (conversation) void trim(conversation, keep).then(() => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }));
    },
    [patch, trim, qc],
  );

  /** Asks again: regenerates the last reply, or resends the last message if the server never got it. */
  const retry = useCallback(
    (opts: TurnOptions = {}) => {
      if (streaming) return;
      let lastUser = -1;
      messages.forEach((m, i) => {
        if (m.role === "user") lastUser = i;
      });
      const user = messages[lastUser];
      if (user?.role !== "user") return;
      const history = messages.slice(0, lastUser + 1);
      if (user.saved && current) void run(history, { conversationId: current, regenerate: true, ...spokenFlag(opts) });
      else
        void run(
          history,
          {
            conversationId: current ?? undefined,
            content: user.content,
            ...spokenFlag(opts),
            ...(user.inputs?.length ? { attachments: user.inputs } : {}),
          },
          user.id,
        );
    },
    [messages, run, streaming, current],
  );

  /** The messages on screen with stored ids, fetching them if any message is missing one (S46). */
  const withIds = useCallback(async () => {
    const shown = latest.current.messages;
    const missing = shown.some((m) => !m.serverId && (m.role === "user" || m.status !== "error"));
    return missing ? refresh() : shown;
  }, [refresh]);

  /** Edits one of the user's messages and sends it again; it and everything after it are replaced (S46). */
  const edit = useCallback(
    async (id: string, text: string, opts: TurnOptions = {}) => {
      const content = text.trim();
      if (!content || streaming || state !== "ready" || !current) return;
      const all = await withIds();
      const at = all.findIndex((m) => m.id === id);
      const target = all[at];
      // The server checks it's one of the user's own messages in this conversation.
      if (!target?.serverId) return;
      const user: ChatMessageView = { id: nextId(), role: "user", content };
      await run(
        [...all.slice(0, at), user],
        { conversationId: current, content, editOf: target.serverId, ...spokenFlag(opts) },
        user.id,
      );
    },
    [run, streaming, state, current, withIds],
  );

  /**
   * Regenerates a reply (S46), optionally with another model or assistant. The reply it replaces is kept as a
   * version; regenerating an earlier reply drops the turns after it.
   */
  const regenerate = useCallback(
    async (id: string, opts: RegenerateOptions = {}) => {
      if (streaming || state !== "ready" || !current) return;
      const all = await withIds();
      const at = all.findIndex((m) => m.id === id);
      const reply = all[at];
      if (reply?.role !== "assistant" || !reply.serverId) return;
      const last = at === all.length - 1;
      await run(all.slice(0, at), {
        conversationId: current,
        regenerate: true,
        ...(last ? {} : { replyId: reply.serverId }),
        ...(opts.connectionId ? { connectionId: opts.connectionId } : {}),
        ...(opts.model ? { model: opts.model } : {}),
        ...(opts.assistantId ? { assistantId: opts.assistantId } : {}),
        ...spokenFlag(opts),
      });
    },
    [run, streaming, state, current, withIds],
  );

  /** Shows another version of a regenerated reply (S46). */
  const switchVersion = useCallback(
    async (id: string, versionId: string) => {
      const conversation = latest.current.current;
      const reply = latest.current.messages.find((m) => m.id === id);
      const version = reply?.role === "assistant" ? reply.versions?.find((v) => v.id === versionId) : undefined;
      if (!conversation || !version || streaming) return false;
      const { showVersion } = await import("./actions/message-actions");
      if (!(await showVersion(conversation, versionId))) return false;
      patch(id, () => ({
        content: version.content,
        status: version.partial ? "stopped" : "done",
        meta: version.modelId ? { model: version.modelId } : undefined,
        ttftMs: undefined,
        tools: undefined,
        error: undefined,
        fallback: undefined,
        serverId: version.id,
      }));
      return true;
    },
    [patch, streaming],
  );

  return {
    messages,
    streaming,
    state,
    send,
    stop,
    retry,
    interrupt,
    edit,
    regenerate,
    switchVersion,
    conversationId: current,
  };
}

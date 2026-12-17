import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { type VoiceCommand, voiceCommand } from "../../../shared/speech/voice-commands";
import { Link, useSearchParam } from "../../lib/router";
import { reportFirstAudio } from "../../lib/usage-client";
import { VoiceSessionController } from "../../voice/session-controller";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { TimerList, useTimers } from "../tools/timers";
import type { VoicePrefs } from "../voice/prefs";
import { DEFAULT_VOICE_PREFS } from "../voice/prefs";
import { type LiveSpeech, SpeakerProvider, useSpeaker } from "../voice/Speaker";
import { VoiceSessionContext } from "../voice/usePushToTalk";
import { AssistantMessage } from "./AssistantMessage";
import { Composer } from "./Composer";
import { spokenError } from "./spoken-error";
import type { TrimReplyFn } from "./trim-reply";
import { type LoadFn, type RegenerateOptions, type SendAttachment, type StreamFn, useChat } from "./useChat";
import { useTurnModel, useTurnStream } from "./useTurnStream";

// Loaded only for conversations with attachments (S44).
const actionsUI = () => import("./actions/MessageActionsUI");
const EditMessage = lazy(() => actionsUI().then((m) => ({ default: m.EditMessage })));
const ConfirmReplace = lazy(() => actionsUI().then((m) => ({ default: m.ConfirmReplace })));
const RegenerateDialog = lazy(() => actionsUI().then((m) => ({ default: m.RegenerateDialog })));

/** What the message actions' shortcuts and palette entries ask the open conversation to do (S46). */
export const MESSAGE_ACTION_EVENT = "jarvis:message-action";
export type MessageAction = "edit" | "regenerate" | "regenerate-with" | "previous-version" | "next-version";

const SentAttachments = lazy(() =>
  import("./attachments/AttachmentViews").then((m) => ({ default: m.SentAttachments })),
);

type ChatPanelProps = {
  empty: React.ReactNode;
  conversationId?: string | null;
  stream?: StreamFn;
  load?: LoadFn;
  /** The user's voice settings: auto-send, engines, language and spoken replies. */
  voice?: VoicePrefs;
  /** Saves an interrupted reply as only what was said (S20); the API by default. */
  trim?: TrimReplyFn;
  /** Shown above the transcript, such as the assistant switch (S22). */
  header?: React.ReactNode;
};

/** The conversation: transcript and composer. `empty` is shown until the first message. */
export function ChatPanel(props: ChatPanelProps) {
  const engines = useVoiceEngines();
  // One voice session per conversation view: the composer drives the microphone, the chat and speaker report.
  const [session] = useState(() => new VoiceSessionController({ recorder: engines.recorder }));
  return (
    <SpeakerProvider prefs={props.voice ?? DEFAULT_VOICE_PREFS}>
      <VoiceSessionContext.Provider value={session}>
        <Conversation {...props} session={session} />
      </VoiceSessionContext.Provider>
    </SpeakerProvider>
  );
}

function Conversation({
  empty,
  conversationId = null,
  stream,
  load,
  voice = DEFAULT_VOICE_PREFS,
  session,
  trim,
  header,
}: ChatPanelProps & { session: VoiceSessionController }) {
  const routed = useTurnStream();
  const vision = useTurnModel(conversationId);
  const timers = useTimers();
  const chat = useChat(
    conversationId,
    stream ?? routed,
    load,
    trim,
    timers ? (run) => void timers.run(run) : undefined,
  );
  const speaker = useSpeaker();
  // Whether the message that started the current reply was spoken, for "speak replies after I speak".
  const spoken = useRef(false);
  // Whether the reply now streaming should be read aloud, when its message was sent, and its live speech.
  const wantsSpeech = useRef(false);
  const sentAt = useRef(0);
  const liveSpeech = useRef<{ id: string; speech: LiveSpeech } | null>(null);
  // The reply of the current turn while it is being read (not one read again with Read aloud), for barge-in.
  const turnReply = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const last = chat.messages.at(-1);
  const lastText = last?.content.length ?? 0;
  const lastStatus = last?.role === "assistant" ? last.status : undefined;

  useEffect(() => {
    if (lastText >= 0) endRef.current?.scrollIntoView?.({ block: "end" });
  }, [lastText]);

  // A search result opens the conversation at the message that matched (S45): scrolled to, marked for a
  // moment and focused, once per result opened.
  const target = useSearchParam("m");
  const reached = useRef<string | null>(null);
  const [marked, setMarked] = useState<string | null>(null);
  const loaded = chat.messages.length;
  useEffect(() => {
    if (!target || reached.current === target || !loaded) return;
    const el = document.getElementById(`m-${target}`);
    if (!el) return;
    reached.current = target;
    el.scrollIntoView?.({ block: "center" });
    el.focus({ preventScroll: true });
    setMarked(target);
  }, [target, loaded]);
  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(null), 2500);
    return () => clearTimeout(timer);
  }, [marked]);

  // S17: read the reply aloud while it streams, sentence by sentence, if the user's setting says so.
  const { live, speak } = speaker;
  const { speakLimit } = voice;
  useEffect(() => {
    if (!last || last.role !== "assistant") return;
    let speech = liveSpeech.current?.id === last.id ? liveSpeech.current.speech : null;
    const settled = last.status !== "streaming";
    // S27: a reply that would have been spoken and fails says so aloud, briefly, instead of going quiet.
    if (last.status === "error" && wantsSpeech.current) {
      speech?.cancel();
      liveSpeech.current = null;
      wantsSpeech.current = false;
      speak(last.id, spokenError(last.error));
      return;
    }
    if (!speech && wantsSpeech.current && last.content && (!settled || last.status === "done")) {
      // S42: a reply read on its own stops at the assistant's speaking limit; Read aloud reads it all.
      speech = live(last.id, sentAt.current, { limit: speakLimit });
      liveSpeech.current = { id: last.id, speech };
      turnReply.current = last.id;
    }
    if (!speech) return;
    if (!settled) return speech.update(last.content);
    liveSpeech.current = null;
    wantsSpeech.current = false;
    if (last.status === "done") {
      speech.update(last.content);
      speech.end();
    } else speech.cancel(); // stopped or failed: say no more
  }, [last, live, speak, speakLimit]);

  // S26: once the reply is saved and has started speaking, add its time to first audio to the usage record.
  const reported = useRef<Set<string>>(new Set());
  const firstAudio = turnReply.current ? speaker.firstAudioMs[turnReply.current] : undefined;
  useEffect(() => {
    const id = turnReply.current;
    if (!id || firstAudio === undefined || lastStatus !== "done" || last?.id !== id) return;
    if (!chat.conversationId || reported.current.has(id)) return;
    reported.current.add(id);
    void reportFirstAudio(chat.conversationId, firstAudio);
  }, [firstAudio, lastStatus, last?.id, chat.conversationId]);

  // S18: tell the voice session what the reply and the speaker are doing, for the orb and captions.
  const replyStatus = useRef<string | undefined>(undefined);
  const { isSpeaking } = speaker;
  useEffect(() => {
    const was = replyStatus.current;
    replyStatus.current = lastStatus;
    if (was === "streaming" && lastStatus && lastStatus !== "streaming") session.replyEnded(isSpeaking());
  }, [lastStatus, session, isSpeaking]);
  const spokenSentence = speaker.spoken?.text;
  useEffect(() => {
    if (spokenSentence) session.speechStarted(spokenSentence);
  }, [spokenSentence, session]);
  const speakingNow = speaker.speakingId !== null;
  const wasSpeaking = useRef(false);
  useEffect(() => {
    if (wasSpeaking.current && !speakingNow) {
      turnReply.current = null;
      session.speechEnded();
    }
    wasSpeaking.current = speakingNow;
  }, [speakingNow, session]);

  const { autoSpeak } = voice;
  const startTurn = (source: "typed" | "voice") => {
    speaker.stop();
    speaker.unlock();
    spoken.current = source === "voice";
    wantsSpeech.current = autoSpeak === "always" || (autoSpeak === "after-voice" && spoken.current);
    sentAt.current = performance.now();
  };

  /**
   * S42: hands-free commands, recognised on the device from what was said, never sent to the model. Each acts on
   * the last reply: carry on reading it, say it again, read its code, or stop.
   */
  const runCommand = (command: VoiceCommand, text: string) => {
    // A command is a turn for the voice session like any message, so hands-free waits for its speech to end
    // before listening again (re-arming would stop it), and barge-in can interrupt it.
    session.turnStarted(text);
    carryOut(command);
    session.replyEnded(speaker.isSpeaking());
  };
  const carryOut = (command: VoiceCommand) => {
    const reply = [...chat.messages].reverse().find((m) => m.role === "assistant" && m.content);
    if (command === "stop") {
      if (chat.streaming || speaker.isSpeaking()) stopReply();
      return;
    }
    speaker.stop();
    if (!reply) return speaker.say("command", ["There's nothing to read yet."]);
    if (command === "continue") {
      if (!speaker.resume(reply.id, reply.content, speakLimit)) speaker.say(reply.id, ["That's everything."]);
    } else if (command === "repeat") {
      // Again from the start, within the same limit.
      speaker.unlock();
      const reading = live(reply.id, undefined, { limit: speakLimit });
      reading.update(reply.content);
      reading.end();
    } else {
      // "Read the code" loads its symbol table when first asked (S46 moved it out of the shell).
      void import("../../../shared/speech/code-speech").then(({ codeForSpeech, lastCodeBlock }) => {
        const block = lastCodeBlock(reply.content);
        speaker.say(reply.id, block ? codeForSpeech(block.code, block.lang) : ["There's no code in my last reply."]);
      });
    }
  };

  const send = (text: string, source: "typed" | "voice", attachments?: SendAttachment[]) => {
    const command = source === "voice" && !attachments?.length ? voiceCommand(text) : null;
    if (command) return runCommand(command, text);
    startTurn(source);
    session.turnStarted(text);
    chat.send(text, { spoken: wantsSpeech.current, attachments });
  };

  const retry = () => {
    startTurn(spoken.current ? "voice" : "typed");
    const asked = [...chat.messages].reverse().find((m) => m.role === "user");
    if (asked) session.turnStarted(asked.content);
    chat.retry({ spoken: wantsSpeech.current });
  };

  // S46: edit a message, regenerate a reply (optionally with another model or assistant), switch versions.
  const [editing, setEditing] = useState<string | null>(null);
  const [regenWith, setRegenWith] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ count: number; go: () => void } | null>(null);
  const afterward = (index: number) => {
    const reply = chat.messages[index]?.role === "user" ? index + 1 : index;
    return Math.max(0, chat.messages.length - reply - 1);
  };
  // Dropping later turns is confirmed first.
  const guarded = (index: number, go: () => void) => {
    const count = afterward(index);
    if (count > 0) setConfirm({ count, go });
    else go();
  };
  const sendEdit = (id: string, text: string) => {
    const index = chat.messages.findIndex((m) => m.id === id);
    guarded(index, () => {
      setEditing(null);
      startTurn("typed");
      session.turnStarted(text);
      void chat.edit(id, text, { spoken: wantsSpeech.current });
    });
  };
  const regenerate = (id: string, opts: RegenerateOptions = {}) => {
    const index = chat.messages.findIndex((m) => m.id === id);
    guarded(index, () => {
      startTurn("typed");
      const asked = chat.messages
        .slice(0, index)
        .reverse()
        .find((m) => m.role === "user");
      if (asked) session.turnStarted(asked.content);
      void chat.regenerate(id, { ...opts, spoken: wantsSpeech.current });
    });
  };
  const lastOf = (role: "user" | "assistant") => [...chat.messages].reverse().find((m) => m.role === role);
  const onAction = (action: MessageAction) => {
    if (chat.streaming) return;
    if (action === "edit") {
      const mine = lastOf("user");
      if (mine) setEditing(mine.id);
      return;
    }
    const reply = lastOf("assistant");
    if (reply?.role !== "assistant") return;
    if (action === "regenerate") regenerate(reply.id);
    else if (action === "regenerate-with") setRegenWith(reply.id);
    else if (reply.versions && reply.versions.length > 1) {
      const at = reply.versions.findIndex((v) => v.id === reply.serverId);
      const to = reply.versions[at + (action === "next-version" ? 1 : -1)];
      if (at >= 0 && to) void chat.switchVersion(reply.id, to.id);
    }
  };
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  useEffect(() => {
    const listen = (e: Event) => actionRef.current((e as CustomEvent<MessageAction>).detail);
    window.addEventListener(MESSAGE_ACTION_EVENT, listen);
    return () => window.removeEventListener(MESSAGE_ACTION_EVENT, listen);
  }, []);

  // Stopping the reply silences it at once, without waiting for the stream to wind down.
  const stopReply = () => {
    wantsSpeech.current = false;
    liveSpeech.current?.speech.cancel();
    liveSpeech.current = null;
    speaker.stop();
    chat.stop();
  };

  // S20 barge-in: the user talked over the reply. Silence it, stop it if it is still coming, and keep only the
  // part that was said, so the next turn's history matches what the user heard.
  const bargeIn = () => {
    const said = speaker.spokenUpTo();
    const reply = turnReply.current;
    turnReply.current = null;
    wantsSpeech.current = false;
    liveSpeech.current?.speech.cancel();
    liveSpeech.current = null;
    speaker.stop();
    if (said && said.id === reply) chat.interrupt(said.id, said.end);
    else if (chat.streaming) chat.stop();
  };

  // Escape while Jarvis is thinking or speaking: stop the reply if it is still coming, else just the speech.
  session.configure({ stopReply: () => (chat.streaming ? stopReply() : speaker.stop()), onBargeIn: bargeIn });

  const voiceStart = () => {
    speaker.stop();
    speaker.unlock();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      <TimerList />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chat.state === "loading" ? (
          <p role="status" className="p-6 text-center text-muted">
            Loading the conversation…
          </p>
        ) : chat.state === "missing" || chat.state === "failed" ? (
          <div className="mx-auto flex max-w-prose flex-col items-center gap-3 p-6 text-center">
            <h1 className="m-0 text-xl font-semibold">
              {chat.state === "missing" ? "That conversation no longer exists" : "The conversation could not be loaded"}
            </h1>
            <Link to="/" className="btn no-underline">
              Start a new conversation
            </Link>
          </div>
        ) : chat.messages.length === 0 ? (
          empty
        ) : (
          <>
            <h1 className="sr-only">Conversation with Jarvis</h1>
            <ol
              aria-label="Conversation"
              className="mx-auto m-0 flex w-full max-w-3xl list-none flex-col gap-6 p-4 sm:p-6"
            >
              {chat.messages.map((m, i) => (
                <li
                  key={m.id}
                  id={`m-${m.id}`}
                  tabIndex={-1}
                  data-found={marked === m.id ? "" : undefined}
                  className={`${m.role === "user" ? "self-end" : "self-stretch"} rounded-lg outline-none data-[found]:ring-2 data-[found]:ring-accent data-[found]:ring-offset-4 data-[found]:ring-offset-canvas`}
                >
                  <h2 className="sr-only">{m.role === "user" ? "You said" : "Jarvis replied"}</h2>
                  {m.role === "user" ? (
                    <div className="flex flex-col items-end gap-2">
                      {m.attachments?.length ? (
                        <Suspense fallback={null}>
                          <SentAttachments items={m.attachments} />
                        </Suspense>
                      ) : null}
                      {editing === m.id ? (
                        <Suspense fallback={null}>
                          <EditMessage
                            initial={m.content}
                            onSend={(text) => sendEdit(m.id, text)}
                            onCancel={() => setEditing(null)}
                          />
                        </Suspense>
                      ) : (
                        <>
                          <p className="m-0 max-w-prose rounded-lg bg-accent-soft px-4 py-2 whitespace-pre-wrap break-words">
                            {m.content}
                          </p>
                          {chat.conversationId && (
                            <button
                              type="button"
                              className="btn-ghost px-2 py-1 text-sm"
                              aria-label={`Edit “${m.content.slice(0, 40)}”`}
                              disabled={chat.streaming}
                              onClick={() => setEditing(m.id)}
                            >
                              Edit
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <AssistantMessage
                      message={m}
                      isLast={i === chat.messages.length - 1}
                      onRetry={retry}
                      busy={chat.streaming}
                      onRegenerate={chat.conversationId ? () => regenerate(m.id) : undefined}
                      onRegenerateWith={chat.conversationId ? () => setRegenWith(m.id) : undefined}
                      onShowVersion={(versionId) => void chat.switchVersion(m.id, versionId)}
                    />
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
        <div ref={endRef} />
      </div>
      <Suspense fallback={null}>
        {confirm && <ConfirmReplace count={confirm.count} onConfirm={confirm.go} onClose={() => setConfirm(null)} />}
        {regenWith && (
          <RegenerateDialog onClose={() => setRegenWith(null)} onRegenerate={(opts) => regenerate(regenWith, opts)} />
        )}
      </Suspense>
      {/* Announce when a reply finishes, rather than every token. */}
      <p className="sr-only" role="status">
        {lastStatus === "done" ? "Jarvis replied." : lastStatus === "error" ? "The reply failed." : ""}
      </p>
      <Composer
        streaming={chat.streaming}
        onSend={send}
        onStop={stopReply}
        voice={voice}
        onVoiceStart={voiceStart}
        vision={vision}
      />
    </div>
  );
}

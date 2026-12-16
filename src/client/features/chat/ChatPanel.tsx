import { useEffect, useRef } from "react";
import { Link } from "../../lib/router";
import type { VoicePrefs } from "../voice/prefs";
import { DEFAULT_VOICE_PREFS } from "../voice/prefs";
import { SpeakerProvider, useSpeaker } from "../voice/Speaker";
import { AssistantMessage } from "./AssistantMessage";
import { Composer } from "./Composer";
import { type LoadFn, type StreamFn, useChat } from "./useChat";
import { useTurnStream } from "./useTurnStream";

type ChatPanelProps = {
  empty: React.ReactNode;
  conversationId?: string | null;
  stream?: StreamFn;
  load?: LoadFn;
  /** The user's voice settings: auto-send, engines, language and spoken replies. */
  voice?: VoicePrefs;
};

/** The conversation: transcript and composer. `empty` is shown until the first message. */
export function ChatPanel(props: ChatPanelProps) {
  return (
    <SpeakerProvider prefs={props.voice ?? DEFAULT_VOICE_PREFS}>
      <Conversation {...props} />
    </SpeakerProvider>
  );
}

function Conversation({ empty, conversationId = null, stream, load, voice = DEFAULT_VOICE_PREFS }: ChatPanelProps) {
  const routed = useTurnStream();
  const chat = useChat(conversationId, stream ?? routed, load);
  const speaker = useSpeaker();
  // Whether the message that started the current reply was spoken, for "speak replies after I speak".
  const spoken = useRef(false);
  const wasStreaming = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const last = chat.messages.at(-1);
  const lastText = last?.content.length ?? 0;
  const lastStatus = last?.role === "assistant" ? last.status : undefined;

  useEffect(() => {
    if (lastText >= 0) endRef.current?.scrollIntoView?.({ block: "end" });
  }, [lastText]);

  // When a reply finishes streaming, read it aloud if the user's setting says so.
  const { speak } = speaker;
  const { autoSpeak } = voice;
  useEffect(() => {
    const finished = wasStreaming.current && !chat.streaming;
    wasStreaming.current = chat.streaming;
    if (!finished || !last || last.role !== "assistant" || last.status !== "done" || !last.content) return;
    if (autoSpeak === "always" || (autoSpeak === "after-voice" && spoken.current)) speak(last.id, last.content);
  }, [chat.streaming, last, autoSpeak, speak]);

  const send = (text: string, source: "typed" | "voice") => {
    speaker.stop();
    spoken.current = source === "voice";
    chat.send(text);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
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
                <li key={m.id} className={m.role === "user" ? "self-end" : "self-stretch"}>
                  <h2 className="sr-only">{m.role === "user" ? "You said" : "Jarvis replied"}</h2>
                  {m.role === "user" ? (
                    <p className="m-0 max-w-prose rounded-lg bg-accent-soft px-4 py-2 whitespace-pre-wrap break-words">
                      {m.content}
                    </p>
                  ) : (
                    <AssistantMessage message={m} isLast={i === chat.messages.length - 1} onRetry={chat.retry} />
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
        <div ref={endRef} />
      </div>
      {/* Announce when a reply finishes, rather than every token. */}
      <p className="sr-only" role="status">
        {lastStatus === "done" ? "Jarvis replied." : lastStatus === "error" ? "The reply failed." : ""}
      </p>
      <Composer streaming={chat.streaming} onSend={send} onStop={chat.stop} voice={voice} onVoiceStart={speaker.stop} />
    </div>
  );
}

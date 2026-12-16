import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { MicButton, VoiceStatus } from "../voice/MicButton";
import { DEFAULT_VOICE_PREFS, type VoicePrefs } from "../voice/prefs";
import { useSpeaker } from "../voice/Speaker";
import { usePushToTalk } from "../voice/usePushToTalk";

/**
 * Message box: Enter sends, Shift+Enter adds a line; Stop replaces Send while a reply streams.
 * Hold the mic button (or Space) to talk: the transcript is sent at once when `autoSend` is on,
 * otherwise it lands in the box to edit.
 */
export function Composer(props: {
  streaming: boolean;
  onSend: (text: string, source: "typed" | "voice") => void;
  /** Called when the user starts talking (to stop a reply being read aloud). */
  onVoiceStart?: () => void;
  onStop: () => void;
  voice?: VoicePrefs;
}) {
  const voice = props.voice ?? DEFAULT_VOICE_PREFS;
  const autoSend = voice.autoSend;
  const [text, setText] = useState("");
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);

  const speaker = useSpeaker();
  const handsFreeRef = useRef(false);
  const ptt = usePushToTalk(
    (heard) => {
      // Hands-free always sends: nobody is at the keyboard to finish the message.
      if ((autoSend || handsFreeRef.current) && !props.streaming && !text.trim()) {
        props.onSend(heard, "voice");
        return;
      }
      // Something is already typed (or auto-send is off): add to it and let the user finish.
      setText((t) => (t.trim() ? `${t.trimEnd()} ${heard}` : heard));
      ref.current?.focus();
    },
    { ...voice, onPress: props.onVoiceStart },
  );
  handsFreeRef.current = ptt.handsFree;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || props.streaming) return;
    props.onSend(text, "typed");
    setText("");
    ref.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-line bg-canvas p-3 sm:p-4">
      <VoiceStatus ptt={ptt} autoSend={autoSend} id={`${id}-voice`} outputLevel={speaker.outputLevel} />
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="sr-only">
          Message Jarvis
        </label>
        <textarea
          id={id}
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={ptt.active ? "Listening…" : "Message Jarvis"}
          className="input max-h-40 min-h-11 flex-1 resize-y"
          aria-describedby={`${id}-hint`}
          data-message-box
        />
        <span id={`${id}-hint`} className="sr-only">
          Enter sends, Shift+Enter starts a new line. Hold the talk button, or the Space bar outside the box, to speak.
        </span>
        <MicButton ptt={ptt} disabled={props.streaming} statusId={`${id}-voice`} />
        {ptt.available ? (
          <button
            type="button"
            className="btn-ghost min-h-11"
            aria-pressed={ptt.handsFree}
            aria-describedby={`${id}-voice`}
            onClick={() => ptt.setHandsFree(!ptt.handsFree)}
          >
            Hands-free
          </button>
        ) : null}
        {props.streaming ? (
          <button type="button" className="btn" onClick={props.onStop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn" disabled={!text.trim()}>
            Send
          </button>
        )}
      </div>
    </form>
  );
}

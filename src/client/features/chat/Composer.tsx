import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";

/** Message box: Enter sends, Shift+Enter adds a line; Stop replaces Send while a reply streams. */
export function Composer(props: { streaming: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const [text, setText] = useState("");
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || props.streaming) return;
    props.onSend(text);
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
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-line bg-canvas p-3 sm:p-4">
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
        placeholder="Message Jarvis"
        className="input max-h-40 min-h-11 flex-1 resize-y"
        aria-describedby={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="sr-only">
        Enter sends, Shift+Enter starts a new line.
      </span>
      {props.streaming ? (
        <button type="button" className="btn" onClick={props.onStop}>
          Stop
        </button>
      ) : (
        <button type="submit" className="btn" disabled={!text.trim()}>
          Send
        </button>
      )}
    </form>
  );
}

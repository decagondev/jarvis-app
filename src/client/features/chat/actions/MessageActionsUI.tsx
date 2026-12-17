import { useEffect, useId, useRef, useState } from "react";
import type { ReplyVersion } from "../../../../shared/validators/conversations";
import { Dialog } from "../../../components/Dialog";
import { useAssistants } from "../../assistants/useAssistants";
import { useConnections } from "../../providers/useConnections";
import { useModels } from "../../providers/useModels";
import type { RegenerateOptions } from "../useChat";

// The message actions' screens (S46), loaded the first time one is used.

/** Editing a sent message in place: Enter sends it again, Shift + Enter adds a line, Escape cancels. */
export function EditMessage(props: { initial: string; onSend: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(props.initial);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
    box.current?.setSelectionRange(props.initial.length, props.initial.length);
  }, [props.initial]);
  const send = () => text.trim() && props.onSend(text);
  return (
    <form
      className="flex w-full max-w-prose flex-col items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        ref={box}
        aria-label="Edit your message"
        className="input min-h-20 w-full resize-y"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            props.onCancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="flex gap-2">
        <button type="button" className="btn-ghost px-3 py-1 text-sm" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn px-3 py-1 text-sm" disabled={!text.trim()}>
          Send edit
        </button>
      </div>
    </form>
  );
}

/** "2 of 3" with previous and next, for a reply that was regenerated. */
export function VersionSwitcher(props: {
  versions: ReplyVersion[];
  currentId: string | undefined;
  disabled?: boolean;
  onShow: (versionId: string) => void;
}) {
  const at = Math.max(
    0,
    props.versions.findIndex((v) => v.id === props.currentId),
  );
  const go = (to: number) => {
    const v = props.versions[to];
    if (v) props.onShow(v.id);
  };
  const model = props.versions[at]?.modelId;
  return (
    <fieldset aria-label="Versions of this reply" className="m-0 flex items-center gap-1 border-0 p-0 text-sm">
      <button
        type="button"
        className="btn-ghost px-2 py-1"
        aria-label="Previous version"
        disabled={props.disabled || at === 0}
        onClick={() => go(at - 1)}
      >
        ‹
      </button>
      <span className="text-muted tabular-nums" aria-live="polite">
        {at + 1} of {props.versions.length}
        {model ? <span className="sr-only">, from {model}</span> : null}
      </span>
      <button
        type="button"
        className="btn-ghost px-2 py-1"
        aria-label="Next version"
        disabled={props.disabled || at === props.versions.length - 1}
        onClick={() => go(at + 1)}
      >
        ›
      </button>
    </fieldset>
  );
}

/** Asks before an edit or a regenerate drops the turns after it. */
export function ConfirmReplace(props: { count: number; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog
      open
      title="Replace the later messages?"
      onClose={props.onClose}
      footer={
        <button
          type="button"
          className="btn"
          onClick={() => {
            props.onClose();
            props.onConfirm();
          }}
        >
          Replace them
        </button>
      }
    >
      <p className="m-0">
        This removes the {props.count === 1 ? "message" : `${props.count} messages`} after it, and their earlier
        versions. This cannot be undone.
      </p>
    </Dialog>
  );
}

/** Regenerate with another assistant, connection or model. Blank choices keep the usual ones. */
export function RegenerateDialog(props: { onRegenerate: (opts: RegenerateOptions) => void; onClose: () => void }) {
  const assistants = useAssistants().data;
  const connections = useConnections().data ?? [];
  const [assistantId, setAssistantId] = useState("");
  const [connectionId, setConnectionId] = useState("");
  const [model, setModel] = useState("");
  const models = useModels(connectionId || null).data?.models ?? [];
  const ids = { assistant: useId(), connection: useId(), model: useId() };
  return (
    <Dialog
      open
      title="Regenerate with…"
      onClose={props.onClose}
      footer={
        <button
          type="submit"
          form="regenerate-with"
          className="btn"
          // A connection needs a model to go with it.
          disabled={Boolean(connectionId) && !model.trim()}
        >
          Regenerate
        </button>
      }
    >
      <form
        id="regenerate-with"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (connectionId && !model.trim()) return;
          props.onClose();
          props.onRegenerate({
            ...(assistantId ? { assistantId } : {}),
            ...(connectionId ? { connectionId, model: model.trim() } : {}),
          });
        }}
      >
        <p className="m-0 text-sm text-muted">The current reply is kept, and you can switch back to it.</p>
        <label htmlFor={ids.assistant} className="text-sm font-medium">
          Assistant
        </label>
        <select
          id={ids.assistant}
          className="input"
          value={assistantId}
          onChange={(e) => setAssistantId(e.target.value)}
        >
          <option value="">The conversation's own</option>
          {(assistants?.assistants ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <label htmlFor={ids.connection} className="text-sm font-medium">
          Connection
        </label>
        <select
          id={ids.connection}
          className="input"
          value={connectionId}
          onChange={(e) => {
            setConnectionId(e.target.value);
            setModel("");
          }}
        >
          <option value="">The assistant's model</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        {connectionId && (
          <>
            <label htmlFor={ids.model} className="text-sm font-medium">
              Model
            </label>
            <input
              id={ids.model}
              className="input"
              list={`${ids.model}-list`}
              value={model}
              placeholder="Choose or type a model id"
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id={`${ids.model}-list`}>
              {models.map((m) => (
                <option key={m.id} value={m.id} />
              ))}
            </datalist>
          </>
        )}
      </form>
    </Dialog>
  );
}

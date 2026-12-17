import {
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  lazy,
  Suspense,
  useId,
  useRef,
  useState,
} from "react";
import { MicButton, VoiceStatus } from "../voice/MicButton";
import { DEFAULT_VOICE_PREFS, type VoicePrefs } from "../voice/prefs";
import { useSpeaker } from "../voice/Speaker";
import { usePushToTalk } from "../voice/usePushToTalk";
import type { PendingAttachment } from "./attachments/prepare-files";
import type { SendAttachment } from "./useChat";
import type { TurnModel } from "./useTurnStream";

/**
 * Message box: Enter sends, Shift+Enter adds a line; Stop replaces Send while a reply streams.
 * Hold the mic button (or Space) to talk: the transcript is sent at once when `autoSend` is on,
 * otherwise it lands in the box to edit.
 */
// Shown only once something is attached, so it loads with the attachment code (S44).
const AttachmentTray = lazy(() => import("./attachments/AttachmentViews").then((m) => ({ default: m.AttachmentTray })));

/** What the file picker offers (S44): the images and text files that can be attached. */
const ACCEPT =
  "image/png,image/jpeg,image/webp,text/*,application/json,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.toml,.txt,.log," +
  ".js,.mjs,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.h,.cpp,.hpp,.cs,.php,.sql,.sh,.ps1,.html,.css,.xml,.diff";

export function Composer(props: {
  streaming: boolean;
  onSend: (text: string, source: "typed" | "voice", attachments?: SendAttachment[]) => void;
  /** The next turn's model, to say before an image is sent that it can't see images (S44). */
  vision?: TurnModel | null;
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
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const [problems, setProblems] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const hasImage = files.some((f) => f.input.kind === "image");
  const vision = props.vision;
  // The vision check loads with the attachment code, the first time something is attached.
  const [check, setCheck] = useState<typeof import("./attachments/prepare-files").visionSupport | null>(null);
  const blind = Boolean(hasImage && vision && check?.(vision.kind, vision.model, vision.flag) === "no");

  const attach = async (picked: File[]) => {
    if (!picked.length) return;
    setPreparing(true);
    try {
      // Loaded the first time something is attached.
      const { prepareFiles, visionSupport } = await import("./attachments/prepare-files");
      setCheck(() => visionSupport);
      const { added, errors } = await prepareFiles(picked, filesRef.current.length);
      setFiles((cur) => [...cur, ...added]);
      setProblems(errors);
    } finally {
      setPreparing(false);
    }
  };
  /** Sends with what's attached, clearing the box; a message of only attachments gets a short question. */
  const sendWith = (said: string, source: "typed" | "voice") => {
    const attached = filesRef.current;
    const words =
      said.trim() ||
      (attached.some((f) => f.input.kind === "image") ? "What's in this image?" : "Please take a look at this file.");
    if (attached.length)
      props.onSend(
        words,
        source,
        attached.map((f) => ({ key: f.key, input: f.input, preview: f.preview })),
      );
    else props.onSend(words, source);
    setFiles([]);
    setProblems([]);
  };
  const ready = (Boolean(text.trim()) || files.length > 0) && !preparing && !blind;

  const speaker = useSpeaker();
  const handsFreeRef = useRef(false);
  const ptt = usePushToTalk(
    (heard) => {
      // Hands-free always sends: nobody is at the keyboard to finish the message.
      if ((autoSend || handsFreeRef.current) && !props.streaming && !text.trim()) {
        sendWith(heard, "voice");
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
    if (!ready || props.streaming) return;
    sendWith(text, "typed");
    setText("");
    ref.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...e.clipboardData.files];
    if (!pasted.length) return;
    e.preventDefault();
    void attach(pasted);
  };
  const onDrop = (e: DragEvent<HTMLFormElement>) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    void attach([...e.dataTransfer.files]);
  };

  return (
    <form
      onSubmit={submit}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={onDrop}
      className="flex flex-col gap-2 border-t border-line bg-canvas p-3 sm:p-4"
    >
      <VoiceStatus ptt={ptt} autoSend={autoSend} id={`${id}-voice`} outputLevel={speaker.outputLevel} />
      {preparing && (
        <p role="status" className="m-0 text-sm text-muted">
          Preparing the attachment…
        </p>
      )}
      {(files.length > 0 || problems.length > 0) && (
        <Suspense fallback={null}>
          <AttachmentTray
            files={files}
            problems={problems}
            blindModel={blind ? (vision?.model ?? "This model") : null}
            onRemove={(key) => setFiles((cur) => cur.filter((x) => x.key !== key))}
          />
        </Suspense>
      )}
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
          onPaste={onPaste}
          placeholder={ptt.active ? "Listening…" : "Message Jarvis"}
          className="input max-h-40 min-h-11 flex-1 resize-y"
          aria-describedby={`${id}-hint`}
          data-message-box
        />
        <span id={`${id}-hint`} className="sr-only">
          Enter sends, Shift+Enter starts a new line. Hold the talk button, or the Space bar outside the box, to speak.
        </span>
        <input
          ref={picker}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            void attach([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="btn-ghost min-h-11"
          aria-label="Attach an image or file"
          title="Attach an image or file (you can also paste or drop one)"
          onClick={() => picker.current?.click()}
        >
          Attach
        </button>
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
          <button type="submit" className="btn" disabled={!ready}>
            Send
          </button>
        )}
      </div>
    </form>
  );
}

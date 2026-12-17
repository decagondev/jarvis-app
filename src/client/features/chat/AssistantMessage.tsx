import { lazy, Suspense, useRef, useState } from "react";
import type { ToolRun } from "../../../shared/ports/tools";
import { TOOL_LABELS } from "../../../shared/tools/ids";
import { isToolId } from "../../../shared/tools/registry";
import { Link } from "../../lib/router";
import { useSpokenHighlight, useUnspokenMark } from "../voice/highlight";
import { useSpeaker } from "../voice/Speaker";
import { MarkdownView } from "./MarkdownView";
import type { ChatMessageView } from "./useChat";

/** The tools a reply used (S23), as short lines above it. Never spoken: only the reply's text is read aloud. */
function ToolsUsed({ tools }: { tools: ToolRun[] }) {
  return (
    <ul aria-label="Tools used" className="m-0 flex list-none flex-col gap-1 p-0">
      {tools.map((t) => (
        <li
          key={t.id}
          className={`w-fit max-w-full rounded-md border px-2 py-1 text-sm break-words ${
            t.ok ? "border-line bg-surface-2 text-muted" : "border-danger/40 text-danger"
          }`}
        >
          <span className="font-medium">{isToolId(t.name) ? TOOL_LABELS[t.name].label : t.name}</span>
          {t.ok ? ": " : " failed: "}
          {t.summary}
        </li>
      ))}
    </ul>
  );
}

type Assistant = Extract<ChatMessageView, { role: "assistant" }>;

const VersionSwitcher = lazy(() => import("./actions/MessageActionsUI").then((m) => ({ default: m.VersionSwitcher })));

/** One assistant reply: streamed Markdown (sanitised), status, copy, retry, regenerate and its versions (S46). */
export function AssistantMessage({
  message,
  isLast,
  onRetry,
  onRegenerate,
  onRegenerateWith,
  onShowVersion,
  busy = false,
}: {
  message: Assistant;
  isLast: boolean;
  onRetry: () => void;
  onRegenerate?: () => void;
  onRegenerateWith?: () => void;
  onShowVersion?: (versionId: string) => void;
  /** Another reply is streaming: actions that start a turn wait. */
  busy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const speaker = useSpeaker();
  const reading = speaker.speakingId === message.id;
  const body = useRef<HTMLDivElement>(null);
  useSpokenHighlight(
    body,
    speaker.spoken?.id === message.id ? (speaker.spoken.shown ?? speaker.spoken.text) : null,
    message.content,
  );
  // S42: speech stopped at the assistant's limit; the rest is marked and can be read on request.
  const cut = speaker.cut?.id === message.id ? speaker.cut : null;
  useUnspokenMark(body, cut, message.content);
  const firstAudio = speaker.firstAudioMs[message.id];
  const settingsHint =
    message.error &&
    (message.error.kind === "auth" || message.error.code === "no_model" || message.error.code === "not_found");

  return (
    <div className="flex flex-col gap-2">
      {message.tools && message.tools.length > 0 && <ToolsUsed tools={message.tools} />}
      {message.content && (
        <MarkdownView
          ref={body}
          source={message.content}
          streaming={message.status === "streaming"}
          speaking={reading}
        />
      )}
      {cut && (
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>Read aloud up to the dotted underline. The rest is on screen, or say "keep going".</span>
          <button
            type="button"
            className="btn-ghost px-2 py-1"
            onClick={() => speaker.resume(message.id, message.content)}
          >
            Keep going
          </button>
        </p>
      )}
      {message.status === "streaming" && !message.content && <p className="m-0 text-muted">Thinking…</p>}
      {message.status === "stopped" && <p className="m-0 text-sm text-muted">Stopped.</p>}
      {message.error && (
        <p role="alert" className="m-0 text-sm text-danger">
          {message.error.message} {settingsHint && <Link to="/settings/providers">Open provider settings</Link>}
        </p>
      )}
      {message.status !== "streaming" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {message.content && (
            <button
              type="button"
              className="btn-ghost px-2 py-1"
              onClick={() => {
                void navigator.clipboard?.writeText(message.content).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          )}
          {message.content && speaker.available && (
            <button
              type="button"
              className="btn-ghost px-2 py-1"
              onClick={() => (reading ? speaker.stop() : speaker.speak(message.id, message.content))}
            >
              {reading ? "Stop reading" : "Read aloud"}
            </button>
          )}
          {isLast && message.status === "error" && (
            <button type="button" className="btn-ghost px-2 py-1" onClick={onRetry}>
              Retry
            </button>
          )}
          {message.status !== "error" && onRegenerate && (
            <button type="button" className="btn-ghost px-2 py-1" disabled={busy} onClick={onRegenerate}>
              Regenerate
            </button>
          )}
          {message.status !== "error" && onRegenerateWith && (
            <button type="button" className="btn-ghost px-2 py-1" disabled={busy} onClick={onRegenerateWith}>
              Another model…
            </button>
          )}
          {message.versions && message.versions.length > 1 && onShowVersion && (
            <Suspense fallback={null}>
              <VersionSwitcher
                versions={message.versions}
                currentId={message.serverId}
                disabled={busy}
                onShow={onShowVersion}
              />
            </Suspense>
          )}
          {message.meta && (
            <span className="text-muted">
              {message.meta.model}
              {message.meta.connectionLabel ? ` · ${message.meta.connectionLabel}` : ""}
              {typeof message.ttftMs === "number" ? ` · first token ${message.ttftMs} ms` : ""}
              {typeof firstAudio === "number" ? ` · first audio ${firstAudio} ms` : ""}
            </span>
          )}
          {message.fallback && <span className="w-full text-muted">Fallback: {message.fallback}.</span>}
        </div>
      )}
    </div>
  );
}

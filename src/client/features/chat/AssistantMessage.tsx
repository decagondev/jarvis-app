import { useMemo, useRef, useState } from "react";
import { renderMarkdown } from "../../lib/markdown";
import { Link } from "../../lib/router";
import { useSpokenHighlight } from "../voice/highlight";
import { useSpeaker } from "../voice/Speaker";
import type { ChatMessageView } from "./useChat";

type Assistant = Extract<ChatMessageView, { role: "assistant" }>;

/** One assistant reply: streamed Markdown (sanitised), status, copy and retry. */
export function AssistantMessage({
  message,
  isLast,
  onRetry,
}: {
  message: Assistant;
  isLast: boolean;
  onRetry: () => void;
}) {
  const html = useMemo(() => renderMarkdown(message.content), [message.content]);
  const [copied, setCopied] = useState(false);
  const speaker = useSpeaker();
  const reading = speaker.speakingId === message.id;
  const body = useRef<HTMLDivElement>(null);
  useSpokenHighlight(body, speaker.spoken?.id === message.id ? speaker.spoken.text : null, html);
  const firstAudio = speaker.firstAudioMs[message.id];
  const settingsHint =
    message.error &&
    (message.error.kind === "auth" || message.error.code === "no_model" || message.error.code === "not_found");

  return (
    <div className="flex flex-col gap-2">
      {message.content && (
        // Sanitised by renderMarkdown: raw HTML is escaped and only safe links survive.
        <div
          ref={body}
          className="md"
          data-speaking={reading || undefined}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: output of the sanitising Markdown renderer
          dangerouslySetInnerHTML={{ __html: html }}
        />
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
          {isLast && (
            <button type="button" className="btn-ghost px-2 py-1" onClick={onRetry}>
              Retry
            </button>
          )}
          {message.meta && (
            <span className="text-muted">
              {message.meta.model}
              {message.meta.connectionLabel ? ` · ${message.meta.connectionLabel}` : ""}
              {typeof message.ttftMs === "number" ? ` · first token ${message.ttftMs} ms` : ""}
              {typeof firstAudio === "number" ? ` · first audio ${firstAudio} ms` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

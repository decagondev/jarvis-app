// Attachment views (S44), loaded on demand: the tray of files about to be sent, and the thumbnails and links of
// files sent with a message.

import type { AttachmentView } from "../useChat";
import type { PendingAttachment } from "./prepare-files";

export function AttachmentTray(props: {
  files: PendingAttachment[];
  problems: string[];
  /** The model, when an image is attached and it can't see images. */
  blindModel: string | null;
  onRemove: (key: string) => void;
}) {
  return (
    <>
      {props.files.length > 0 && (
        <ul aria-label="Attachments" className="m-0 flex list-none flex-wrap gap-2 p-0">
          {props.files.map((f) => (
            <li
              key={f.key}
              className="flex items-center gap-2 rounded-md border border-line bg-surface px-2 py-1 text-sm"
            >
              {f.preview ? <img src={f.preview} alt="" className="h-8 w-8 rounded object-cover" /> : null}
              <span className="max-w-48 truncate">{f.input.name}</span>
              <button
                type="button"
                className="btn-ghost min-h-8 px-2"
                aria-label={`Remove ${f.input.name}`}
                onClick={() => props.onRemove(f.key)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {(props.problems.length > 0 || props.blindModel) && (
        <div role="alert" className="flex flex-col gap-1 text-sm text-danger">
          {props.blindModel && (
            <p className="m-0">{props.blindModel} can't see images. Choose a model with vision, or remove the image.</p>
          )}
          {props.problems.map((p) => (
            <p key={p} className="m-0">
              {p}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/** Thumbnails of the images and links to the files sent with a message (S44). */
export function SentAttachments({ items }: { items: AttachmentView[] }) {
  return (
    <ul aria-label="Attached" className="m-0 flex list-none flex-wrap justify-end gap-2 p-0">
      {items.map((a) =>
        a.kind === "image" ? (
          <li key={a.key}>
            {a.src ? (
              <a href={a.src} target="_blank" rel="noopener noreferrer" title={`Open ${a.name}`}>
                <img
                  src={a.src}
                  alt={a.name}
                  loading="lazy"
                  className="h-32 w-auto max-w-60 rounded-lg border border-line bg-surface object-cover"
                />
              </a>
            ) : (
              <span className="text-sm text-muted">{a.name}</span>
            )}
          </li>
        ) : (
          <li key={a.key} className="rounded-md border border-line bg-surface px-2 py-1 text-sm">
            {a.src ? (
              <a href={a.src} download={a.name}>
                {a.name}
              </a>
            ) : (
              a.name
            )}
          </li>
        ),
      )}
    </ul>
  );
}

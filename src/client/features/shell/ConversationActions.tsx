import { useEffect } from "react";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import { Dialog } from "../../components/Dialog";
import { TextField } from "../../components/TextField";
import { navigate } from "../../lib/router";
import {
  exportUrl,
  useDeleteConversation,
  usePinConversation,
  useRenameConversation,
} from "../conversations/useConversations";

// A conversation's actions (S45) and its rename and delete dialogs, loaded the first time they're used.

export type Target = { id: string; title: string };

/** Pin, rename, export and delete, shown under a conversation in the sidebar. */
export function RowActions(props: {
  c: ConversationSummary;
  onDone: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { c } = props;
  const pin = usePinConversation();
  return (
    <div className="flex flex-wrap gap-1">
      <button
        type="button"
        className="btn-ghost px-2 py-1 text-xs"
        aria-label={`${c.pinned ? "Unpin" : "Pin"} “${c.title}”`}
        disabled={pin.isPending}
        onClick={() => pin.mutate({ id: c.id, pinned: !c.pinned }, { onSuccess: props.onDone })}
      >
        {c.pinned ? "Unpin" : "Pin"}
      </button>
      <button
        type="button"
        className="btn-ghost px-2 py-1 text-xs"
        aria-label={`Rename “${c.title}”`}
        onClick={props.onRename}
      >
        Rename
      </button>
      <a
        className="btn-ghost px-2 py-1 text-xs no-underline"
        href={exportUrl(c.id, "md")}
        download
        aria-label={`Export “${c.title}” as Markdown`}
      >
        Markdown
      </a>
      <a
        className="btn-ghost px-2 py-1 text-xs no-underline"
        href={exportUrl(c.id, "json")}
        download
        aria-label={`Export “${c.title}” as JSON`}
      >
        JSON
      </a>
      <button
        type="button"
        className="btn-ghost px-2 py-1 text-xs text-danger"
        aria-label={`Delete “${c.title}”`}
        onClick={props.onDelete}
      >
        Delete
      </button>
      {pin.isError && (
        <p role="alert" className="m-0 w-full text-sm text-danger">
          {pin.error.message}
        </p>
      )}
    </div>
  );
}

export function RenameDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const rename = useRenameConversation();
  const { reset } = rename;
  // A fresh form, without the last attempt's error, each time it opens.
  useEffect(() => {
    if (target) reset();
  }, [target, reset]);
  return (
    <Dialog
      open={target !== null}
      title="Rename conversation"
      onClose={onClose}
      footer={
        <button type="submit" form="rename-conversation" className="btn" disabled={rename.isPending}>
          Save
        </button>
      }
    >
      <form
        id="rename-conversation"
        onSubmit={(e) => {
          e.preventDefault();
          if (!target) return;
          const title = String(new FormData(e.currentTarget).get("title") ?? "");
          rename.mutate({ id: target.id, title }, { onSuccess: onClose });
        }}
      >
        {target && (
          <TextField
            key={target.id}
            name="title"
            label="Title"
            defaultValue={target.title}
            error={rename.error?.message}
          />
        )}
      </form>
    </Dialog>
  );
}

export function DeleteDialog(props: { target: Target | null; currentId: string | null; onClose: () => void }) {
  const remove = useDeleteConversation();
  const { reset } = remove;
  const { target, onClose } = props;
  useEffect(() => {
    if (target) reset();
  }, [target, reset]);
  return (
    <Dialog
      open={target !== null}
      title="Delete conversation?"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn border-danger text-danger"
          disabled={remove.isPending}
          onClick={() => {
            if (!target) return;
            const id = target.id;
            remove.mutate(id, {
              onSuccess: () => {
                onClose();
                if (id === props.currentId) navigate("/", { replace: true });
              },
            });
          }}
        >
          Delete
        </button>
      }
    >
      <p className="m-0">“{target?.title}” and all its messages will be deleted. This cannot be undone.</p>
      {remove.error && (
        <p role="alert" className="m-0 mt-2 text-sm text-danger">
          {remove.error.message}
        </p>
      )}
    </Dialog>
  );
}

import { useDeferredValue, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { TextField } from "../../components/TextField";
import { Link, navigate } from "../../lib/router";
import { useConversations, useDeleteConversation, useRenameConversation } from "../conversations/useConversations";

type Target = { id: string; title: string };

/** Conversation history: new, search, open, rename and delete. */
export function Sidebar({ currentId = null }: { currentId?: string | null }) {
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim());
  const list = useConversations(q);
  const rename = useRenameConversation();
  const remove = useDeleteConversation();
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Target | null>(null);

  const items = list.data ?? [];
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <Link to="/" className="btn justify-center no-underline">
        New conversation
      </Link>
      <h2 className="m-0 text-xs font-semibold tracking-wide text-muted uppercase">Conversations</h2>
      <input
        type="search"
        aria-label="Search conversations"
        placeholder="Search"
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {list.isError ? (
        <p role="alert" className="m-0 text-sm text-danger">
          Conversations could not be loaded.
        </p>
      ) : list.isPending ? (
        <p className="m-0 text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        q ? (
          <p className="m-0 text-sm text-muted">No conversations match “{q}”.</p>
        ) : (
          <EmptyState title="No conversations yet">Your conversations with Jarvis will be listed here.</EmptyState>
        )
      ) : (
        <ul aria-label="Conversation history" className="m-0 flex list-none flex-col gap-1 p-0">
          {items.map((c) => (
            <li key={c.id} className="group flex items-center gap-1">
              <Link
                to={`/c/${c.id}`}
                aria-current={c.id === currentId ? "page" : undefined}
                className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-ink no-underline hover:bg-surface-2 aria-[current=page]:bg-surface-2 aria-[current=page]:font-semibold"
                title={c.title}
              >
                {c.title}
              </Link>
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-xs"
                aria-label={`Rename “${c.title}”`}
                onClick={() => {
                  rename.reset();
                  setRenaming(c);
                }}
              >
                Rename
              </button>
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-xs"
                aria-label={`Delete “${c.title}”`}
                onClick={() => {
                  remove.reset();
                  setDeleting(c);
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={renaming !== null}
        title="Rename conversation"
        onClose={() => setRenaming(null)}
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
            if (!renaming) return;
            const title = String(new FormData(e.currentTarget).get("title") ?? "");
            rename.mutate({ id: renaming.id, title }, { onSuccess: () => setRenaming(null) });
          }}
        >
          {renaming && (
            <TextField
              key={renaming.id}
              name="title"
              label="Title"
              defaultValue={renaming.title}
              error={rename.error?.message}
            />
          )}
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        title="Delete conversation?"
        onClose={() => setDeleting(null)}
        footer={
          <button
            type="button"
            className="btn border-danger text-danger"
            disabled={remove.isPending}
            onClick={() => {
              if (!deleting) return;
              const id = deleting.id;
              remove.mutate(id, {
                onSuccess: () => {
                  setDeleting(null);
                  if (id === currentId) navigate("/", { replace: true });
                },
              });
            }}
          >
            Delete
          </button>
        }
      >
        <p className="m-0">“{deleting?.title}” and all its messages will be deleted. This cannot be undone.</p>
        {remove.error && (
          <p role="alert" className="m-0 mt-2 text-sm text-danger">
            {remove.error.message}
          </p>
        )}
      </Dialog>
    </div>
  );
}

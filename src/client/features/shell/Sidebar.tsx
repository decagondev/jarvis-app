import { useDeferredValue, useState } from "react";
import type { SearchMatch } from "../../../shared/chat/library";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { TextField } from "../../components/TextField";
import { Link, navigate } from "../../lib/router";
import {
  exportUrl,
  useConversations,
  useDeleteConversation,
  usePinConversation,
  useRenameConversation,
} from "../conversations/useConversations";

type Target = { id: string; title: string };

/** The matched words of a search result's snippet, marked (S45). */
function Snippet({ match }: { match: SearchMatch }) {
  const { snippet, start, length } = match;
  return (
    <span className="mt-0.5 line-clamp-2 block text-xs font-normal whitespace-normal text-muted">
      {snippet.slice(0, start)}
      <mark className="rounded-sm bg-accent-soft px-0.5 text-ink">{snippet.slice(start, start + length)}</mark>
      {snippet.slice(start + length)}
    </span>
  );
}

/** Conversation history: new, search, open, pin, rename, export and delete. */
export function Sidebar({ currentId = null }: { currentId?: string | null }) {
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim());
  const list = useConversations(q);
  const rename = useRenameConversation();
  const pin = usePinConversation();
  const remove = useDeleteConversation();
  const [open, setOpen] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Target | null>(null);

  const items = list.data ?? [];
  // Pinned conversations get their own group, except in search results (S45).
  const pinned = q ? [] : items.filter((c) => c.pinned);
  const rest = q ? items : items.filter((c) => !c.pinned);

  const row = (c: ConversationSummary) => {
    const actionsId = `conversation-actions-${c.id}`;
    const shown = open === c.id;
    return (
      <li key={c.id} className="flex flex-col">
        <div className="flex items-center gap-1">
          <Link
            to={c.match ? `/c/${c.id}?m=${encodeURIComponent(c.match.messageId)}` : `/c/${c.id}`}
            aria-current={c.id === currentId ? "page" : undefined}
            className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-ink no-underline hover:bg-surface-2 aria-[current=page]:bg-surface-2 aria-[current=page]:font-semibold"
            title={c.title}
          >
            {c.title}
            {c.match && <Snippet match={c.match} />}
          </Link>
          <button
            type="button"
            className="btn-ghost px-2 py-1 text-xs"
            aria-label={`Actions for “${c.title}”`}
            aria-expanded={shown}
            aria-controls={actionsId}
            onClick={() => setOpen(shown ? null : c.id)}
          >
            ⋯
          </button>
        </div>
        <div id={actionsId} hidden={!shown} className="flex flex-wrap gap-1 px-1 pt-1 pb-2">
          <button
            type="button"
            className="btn-ghost px-2 py-1 text-xs"
            aria-label={`${c.pinned ? "Unpin" : "Pin"} “${c.title}”`}
            disabled={pin.isPending}
            onClick={() => pin.mutate({ id: c.id, pinned: !c.pinned }, { onSuccess: () => setOpen(null) })}
          >
            {c.pinned ? "Unpin" : "Pin"}
          </button>
          <button
            type="button"
            className="btn-ghost px-2 py-1 text-xs"
            aria-label={`Rename “${c.title}”`}
            onClick={() => {
              rename.reset();
              setOpen(null);
              setRenaming(c);
            }}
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
            onClick={() => {
              remove.reset();
              setOpen(null);
              setDeleting(c);
            }}
          >
            Delete
          </button>
        </div>
      </li>
    );
  };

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
        data-conversation-search
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {pin.isError && (
        <p role="alert" className="m-0 text-sm text-danger">
          {pin.error.message}
        </p>
      )}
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
        <>
          {pinned.length > 0 && (
            <>
              <h3 className="m-0 text-xs font-semibold text-muted">Pinned</h3>
              <ul aria-label="Pinned conversations" className="m-0 flex list-none flex-col gap-1 p-0">
                {pinned.map(row)}
              </ul>
              {rest.length > 0 && <h3 className="m-0 text-xs font-semibold text-muted">Recent</h3>}
            </>
          )}
          {rest.length > 0 && (
            <ul aria-label="Conversation history" className="m-0 flex list-none flex-col gap-1 p-0">
              {rest.map(row)}
            </ul>
          )}
        </>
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

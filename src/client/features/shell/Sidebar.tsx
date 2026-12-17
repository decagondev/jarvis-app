import { lazy, Suspense, useDeferredValue, useState } from "react";
import type { SearchMatch } from "../../../shared/chat/library";
import type { ConversationSummary } from "../../../shared/validators/conversations";
import { EmptyState } from "../../components/EmptyState";
import { Link } from "../../lib/router";
import { useConversations } from "../conversations/useConversations";
import type { Target } from "./ConversationActions";

// A row's actions and the rename and delete dialogs load on first use (S46 moved them out of the shell).
const actions = () => import("./ConversationActions");
const RowActions = lazy(() => actions().then((m) => ({ default: m.RowActions })));
const RenameDialog = lazy(() => actions().then((m) => ({ default: m.RenameDialog })));
const DeleteDialog = lazy(() => actions().then((m) => ({ default: m.DeleteDialog })));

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
  const [open, setOpen] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Target | null>(null);
  // The dialogs load the first time they're wanted, and stay mounted after.
  const [used, setUsed] = useState({ rename: false, remove: false });
  if (renaming && !used.rename) setUsed((u) => ({ ...u, rename: true }));
  if (deleting && !used.remove) setUsed((u) => ({ ...u, remove: true }));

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
        <div id={actionsId} hidden={!shown} className="px-1 pt-1 pb-2">
          {shown && (
            <Suspense fallback={null}>
              <RowActions
                c={c}
                onDone={() => setOpen(null)}
                onRename={() => {
                  setOpen(null);
                  setRenaming(c);
                }}
                onDelete={() => {
                  setOpen(null);
                  setDeleting(c);
                }}
              />
            </Suspense>
          )}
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

      <Suspense fallback={null}>
        {used.rename && <RenameDialog target={renaming} onClose={() => setRenaming(null)} />}
        {used.remove && <DeleteDialog target={deleting} currentId={currentId} onClose={() => setDeleting(null)} />}
      </Suspense>
    </div>
  );
}

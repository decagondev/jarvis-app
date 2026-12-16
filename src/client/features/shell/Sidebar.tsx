import { EmptyState } from "../../components/EmptyState";

/** Conversation history. Conversations arrive in S11; until then this shows the empty state. */
export function Sidebar() {
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <button type="button" className="btn justify-center" disabled title="Arrives with text chat (S09)">
        New conversation
      </button>
      <h2 className="m-0 text-xs font-semibold tracking-wide text-muted uppercase">Conversations</h2>
      <EmptyState title="No conversations yet">Your conversations with Jarvis will be listed here.</EmptyState>
    </div>
  );
}

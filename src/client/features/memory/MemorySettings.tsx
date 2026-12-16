import { useId, useState } from "react";
import { MAX_MEMORY_CHARS } from "../../../shared/ports/memory";
import type { MemoryView } from "../../../shared/validators/memories";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { useToast } from "../../components/Toast";
import { useAssistants } from "../assistants/useAssistants";
import { useMemories, useMemoryMutations } from "./useMemories";

function EditMemory({ memory, onDone }: { memory: MemoryView; onDone: () => void }) {
  const [text, setText] = useState(memory.content);
  const [error, setError] = useState<string>();
  const m = useMemoryMutations();
  const id = useId();
  const save = () => {
    if (!text.trim()) return setError("A memory can't be empty");
    m.update.mutate({ id: memory.id, content: text }, { onSuccess: onDone, onError: (e) => setError(e.message) });
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Edit memory
      </label>
      <textarea
        id={id}
        className="input min-h-16"
        value={text}
        maxLength={MAX_MEMORY_CHARS}
        onChange={(e) => setText(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        // biome-ignore lint/a11y/noAutofocus: the field the user just asked to edit
        autoFocus
      />
      {error && (
        <p id={`${id}-error`} className="m-0 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn" onClick={save} disabled={m.update.isPending}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * Settings → Memory (S24): every fact Jarvis was asked to remember, which assistant can see it, and controls to
 * edit, delete or clear them. Nothing is saved here by Jarvis without a visible "Remembered" line in a conversation.
 */
export function MemorySettings() {
  const list = useMemories();
  const assistants = useAssistants();
  const m = useMemoryMutations();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const names = new Map((assistants.data?.assistants ?? []).map((a) => [a.id, a.name]));
  const scopeLabel = (mem: MemoryView) =>
    mem.assistantId ? `Only ${names.get(mem.assistantId) ?? "one assistant"}` : "Shared";
  const memories = list.data ?? [];

  return (
    <section aria-labelledby="memory-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="memory-heading" className="m-0 text-base font-semibold">
          Memory
        </h2>
        {memories.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => setClearing(true)}>
            Clear all
          </button>
        )}
      </div>
      <p className="m-0 text-sm text-muted">
        Jarvis remembers a fact only when it uses its Remember tool, and every save shows in the conversation. Relevant
        memories are given to it at the start of each reply. An assistant with its own memory only sees its own.
      </p>
      {list.isPending && <p className="m-0 text-muted">Loading memories…</p>}
      {list.isError && (
        <p role="alert" className="m-0 text-danger">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && memories.length === 0 && (
        <EmptyState title="Nothing remembered yet">
          Ask Jarvis to remember something, such as “Remember that I prefer tea.”
        </EmptyState>
      )}
      {memories.length > 0 && (
        <ul aria-label="Memories" className="m-0 flex list-none flex-col gap-2 p-0">
          {memories.map((mem) => (
            <li key={mem.id} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
              {editing === mem.id ? (
                <EditMemory memory={mem} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <p className="m-0 break-words">{mem.content}</p>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted">
                      {scopeLabel(mem)} · {new Date(mem.updatedAt).toLocaleDateString()}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost px-2 py-1"
                      aria-label={`Edit memory: ${mem.content.slice(0, 60)}`}
                      onClick={() => setEditing(mem.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-ghost px-2 py-1"
                      aria-label={`Delete memory: ${mem.content.slice(0, 60)}`}
                      onClick={() =>
                        m.remove.mutate(mem.id, {
                          onSuccess: () => toast.show("Memory deleted.", "success"),
                          onError: (e) => toast.show(e.message, "error"),
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={clearing}
        title="Clear all memories?"
        onClose={() => setClearing(false)}
        footer={
          <button
            type="button"
            className="btn"
            disabled={m.clear.isPending}
            onClick={() =>
              m.clear.mutate(undefined, {
                onSuccess: (n) => {
                  setClearing(false);
                  toast.show(`${n} ${n === 1 ? "memory" : "memories"} cleared.`, "success");
                },
                onError: (e) => toast.show(e.message, "error"),
              })
            }
          >
            Clear all
          </button>
        }
      >
        <p className="m-0">
          This deletes all {memories.length} {memories.length === 1 ? "memory" : "memories"}, for every assistant. It
          can't be undone.
        </p>
      </Dialog>
    </section>
  );
}

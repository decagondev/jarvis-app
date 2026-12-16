import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ConnectionTestResult } from "../../../shared/ports/connection-tester";
import { PROVIDER_PRESETS } from "../../../shared/providers/presets";
import type { ConnectionView } from "../../../shared/validators/connections";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { useToast } from "../../components/Toast";
import { BrowserReach, reachKey } from "./BrowserReach";
import { ConnectionForm, type ConnectionFormValues } from "./ConnectionForm";
import { DefaultModel } from "./DefaultModel";
import { ApiError, useConnectionMutations, useConnections } from "./useConnections";

const TEST_TEXT: Record<ConnectionTestResult["status"], string> = {
  ok: "Connected",
  auth_error: "Key rejected",
  upstream_error: "Provider error",
  network_error: "Unreachable",
};

function describeResult(r: ConnectionTestResult) {
  return r.status === "ok" ? `${TEST_TEXT.ok} (${r.latencyMs} ms)` : `${TEST_TEXT[r.status]}: ${r.message}`;
}

type Editing = { mode: "create" } | { mode: "edit"; connection: ConnectionView } | null;

/** Settings → Providers: add, edit, test and delete provider connections. */
export function ProvidersSettings() {
  const connections = useConnections();
  const m = useConnectionMutations();
  const toast = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<ConnectionView | null>(null);
  const [results, setResults] = useState<Record<string, ConnectionTestResult | "testing">>({});
  const [formError, setFormError] = useState<{ field?: string; message: string }>();

  const close = () => {
    setEditing(null);
    setFormError(undefined);
  };

  const onSubmit = (values: ConnectionFormValues) => {
    const onError = (e: Error) =>
      setFormError({ field: e instanceof ApiError ? e.field : undefined, message: e.message });
    const done = { onSuccess: close, onError };
    if (values.mode === "create") {
      m.create.mutate(values.input, {
        ...done,
        onSuccess: () => {
          close();
          toast.show("Connection saved.", "success");
        },
      });
    } else if (editing?.mode === "edit") {
      m.update.mutate({ id: editing.connection.id, ...values.input }, done);
    }
  };

  const runTest = (id: string) => {
    setResults((r) => ({ ...r, [id]: "testing" }));
    m.test.mutate(id, {
      onSuccess: (result) => setResults((r) => ({ ...r, [id]: result })),
      onError: (e) => {
        setResults(({ [id]: _gone, ...rest }) => rest);
        toast.show(e.message, "error");
      },
    });
  };

  const addButton = (
    <button type="button" className="btn" onClick={() => setEditing({ mode: "create" })}>
      Add connection
    </button>
  );

  return (
    <section aria-labelledby="providers-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="providers-heading" className="m-0 text-base font-semibold">
          Provider connections
        </h2>
        {connections.data && connections.data.length > 0 && addButton}
      </div>

      {connections.isPending && <p className="m-0 text-muted">Loading connections…</p>}
      {connections.isError && (
        <p role="alert" className="m-0 text-danger">
          {connections.error.message}
        </p>
      )}
      {connections.data?.length === 0 && (
        <EmptyState title="No providers connected" action={addButton}>
          Connect a provider with your own API key. Keys are encrypted on the server and never sent back to the browser.
        </EmptyState>
      )}

      {connections.data && connections.data.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {connections.data.map((c) => {
            const result = results[c.id];
            return (
              <li key={c.id} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="m-0 text-base font-semibold">{c.label}</h3>
                  <span className="text-sm text-muted">
                    {PROVIDER_PRESETS[c.kind]?.label ?? c.kind}
                    {c.baseUrl ? ` · ${c.baseUrl}` : ""}
                    {c.transport === "browser" ? " · from this browser" : ` · key ${c.keyHint ?? "none"}`}
                  </span>
                </div>
                <p role="status" className="m-0 min-h-5 text-sm">
                  {c.transport === "browser" ? (
                    <BrowserReach connection={c} />
                  ) : result === "testing" ? (
                    "Testing…"
                  ) : result ? (
                    <span className={result.status === "ok" ? "text-success" : "text-danger"}>
                      {describeResult(result)}
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={result === "testing"}
                    aria-label={`Test ${c.label}`}
                    onClick={() =>
                      c.transport === "browser" ? void qc.refetchQueries({ queryKey: reachKey(c) }) : runTest(c.id)
                    }
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Edit ${c.label}`}
                    onClick={() => setEditing({ mode: "edit", connection: c })}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Delete ${c.label}`}
                    onClick={() => setDeleting(c)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {connections.data && connections.data.length > 0 && <DefaultModel connections={connections.data} />}

      <Dialog
        open={editing !== null}
        title={editing?.mode === "edit" ? `Edit ${editing.connection.label}` : "Add a connection"}
        onClose={close}
        footer={
          <button
            type="submit"
            form="connection-form"
            className="btn"
            disabled={m.create.isPending || m.update.isPending}
          >
            Save
          </button>
        }
      >
        {editing && (
          <ConnectionForm
            key={editing.mode === "edit" ? editing.connection.id : "new"}
            id="connection-form"
            existing={editing.mode === "edit" ? editing.connection : undefined}
            onSubmit={onSubmit}
            serverError={formError}
          />
        )}
      </Dialog>

      <Dialog
        open={deleting !== null}
        title={`Delete ${deleting?.label ?? "connection"}?`}
        onClose={() => setDeleting(null)}
        footer={
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!deleting) return;
              const target = deleting;
              m.remove.mutate(target.id, {
                onSuccess: () => {
                  setDeleting(null);
                  toast.show(`${target.label} deleted.`, "success");
                },
                onError: (e) => toast.show(e.message, "error"),
              });
            }}
          >
            Delete
          </button>
        }
      >
        <p className="m-0">The stored key is destroyed. Assistants using this connection will stop working.</p>
      </Dialog>
    </section>
  );
}

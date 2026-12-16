import { type FormEvent, useId, useMemo, useState } from "react";
import type { ModelInfo } from "../../../shared/ports/models";
import { useModels } from "./useModels";

const SHOWN = 50;

const formatContext = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k context` : `${n} context`);
const formatPrice = (p: NonNullable<ModelInfo["pricing"]>) =>
  `$${p.inputPerMTok} in / $${p.outputPerMTok} out per M tokens`;

function Badges({ model }: { model: ModelInfo }) {
  const badges = [
    model.supportsTools && "Tools",
    model.supportsVision && "Vision",
    model.contextWindow && formatContext(model.contextWindow),
    model.pricing && formatPrice(model.pricing),
  ].filter(Boolean) as string[];
  if (badges.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {badges.map((b) => (
        <span key={b} className="rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
          {b}
        </span>
      ))}
    </span>
  );
}

/**
 * Searchable model list for one connection, as a radio group (native keyboard support), with
 * capability badges, a refresh and a manual model id for anything the list does not show.
 */
export function ModelPicker(props: {
  connectionId: string;
  value: string | null;
  onChange: (modelId: string) => void;
}) {
  const models = useModels(props.connectionId);
  const [search, setSearch] = useState("");
  const [manual, setManual] = useState("");
  const [refreshError, setRefreshError] = useState<string>();
  const ids = { search: useId(), manual: useId(), name: useId() };

  const all = models.data?.models ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? all.filter((m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)) : all;
  }, [all, search]);
  const shown = filtered.slice(0, SHOWN);
  const custom = props.value && !all.some((m) => m.id === props.value) ? props.value : null;

  const submitManual = (e: FormEvent) => {
    e.preventDefault();
    if (manual.trim()) props.onChange(manual.trim());
    setManual("");
  };

  const error = refreshError ?? models.data?.error?.message;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-sm text-muted">
          {models.isPending
            ? "Loading models…"
            : models.data?.fetchedAt
              ? `${all.length} models · updated ${new Date(models.data.fetchedAt).toLocaleString()}`
              : "No model list yet"}
        </p>
        <button
          type="button"
          className="btn-ghost"
          disabled={models.refreshing}
          onClick={() => {
            setRefreshError(undefined);
            models.refresh().catch((e: Error) => setRefreshError(e.message));
          }}
        >
          {models.refreshing ? "Refreshing…" : "Refresh list"}
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-sm text-danger">
          Could not refresh the model list: {error}
        </p>
      )}
      {all.length > 0 && (
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.search} className="text-sm font-medium">
            Search models
          </label>
          <input
            id={ids.search}
            type="search"
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
          />
        </div>
      )}
      {(shown.length > 0 || custom) && (
        <fieldset className="m-0 flex max-h-80 flex-col gap-1 overflow-y-auto rounded-md border border-line p-2">
          <legend className="sr-only">Model</legend>
          {custom && (
            <label className="flex items-start gap-2 rounded-sm p-2 hover:bg-surface-2">
              <input type="radio" name={ids.name} checked readOnly className="mt-1" />
              <span className="flex flex-col">
                <span className="font-medium">{custom}</span>
                <span className="text-xs text-muted">Entered by hand</span>
              </span>
            </label>
          )}
          {shown.map((m) => (
            <label key={m.id} className="flex items-start gap-2 rounded-sm p-2 hover:bg-surface-2">
              <input
                type="radio"
                name={ids.name}
                value={m.id}
                checked={props.value === m.id}
                onChange={() => props.onChange(m.id)}
                className="mt-1"
              />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="font-medium break-words">{m.label}</span>
                {m.label !== m.id && <span className="text-xs break-all text-muted">{m.id}</span>}
                <Badges model={m} />
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {filtered.length > SHOWN && (
        <p className="m-0 text-sm text-muted">
          Showing {SHOWN} of {filtered.length}. Search to narrow the list.
        </p>
      )}
      {all.length > 0 && filtered.length === 0 && <p className="m-0 text-sm text-muted">No models match “{search}”.</p>}
      <form onSubmit={submitManual} className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={ids.manual} className="text-sm font-medium">
            Or enter a model id
          </label>
          <input
            id={ids.manual}
            className="input"
            value={manual}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setManual(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-ghost" disabled={!manual.trim()}>
          Use this model
        </button>
      </form>
    </div>
  );
}

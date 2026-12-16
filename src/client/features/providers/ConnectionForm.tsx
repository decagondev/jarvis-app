import { type FormEvent, useState } from "react";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind } from "../../../shared/providers/presets";
import {
  type ConnectionView,
  createConnectionSchema,
  updateConnectionSchema,
} from "../../../shared/validators/connections";
import { TextField } from "../../components/TextField";

type Errors = Partial<Record<"kind" | "label" | "apiKey" | "form", string>>;

export type ConnectionFormValues =
  | { mode: "create"; kind: ProviderKind; label: string; apiKey: string }
  | { mode: "edit"; label?: string; apiKey?: string };

/**
 * Add or edit a connection. Renders from the shared preset data, so new providers need no edits here.
 * The key field is write-only: an existing key is shown as its masked hint and never prefilled.
 */
export function ConnectionForm(props: {
  id: string;
  existing?: ConnectionView;
  onSubmit: (values: ConnectionFormValues) => void;
  serverError?: string;
}) {
  const [errors, setErrors] = useState<Errors>({});
  const [kind, setKind] = useState<ProviderKind>(props.existing?.kind ?? PROVIDER_KINDS[0]);
  const preset = PROVIDER_PRESETS[kind];

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const next: Errors = {};
    if (props.existing) {
      const input = {
        label: data.label === props.existing.label ? undefined : data.label,
        apiKey: data.apiKey?.trim() ? data.apiKey : undefined,
      };
      const parsed = updateConnectionSchema.safeParse(input);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) next[(issue.path[0] as keyof Errors) ?? "form"] = issue.message;
        if (next.form === "Nothing to update") next.form = "Change the name or enter a new key.";
        setErrors(next);
        return;
      }
      setErrors({});
      props.onSubmit({ mode: "edit", ...parsed.data });
      return;
    }
    const parsed = createConnectionSchema.safeParse({ kind, label: data.label, apiKey: data.apiKey });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) next[issue.path[0] as keyof Errors] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    props.onSubmit({ mode: "create", ...parsed.data });
  };

  return (
    <form id={props.id} noValidate onSubmit={submit} className="flex flex-col gap-4">
      {!props.existing && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${props.id}-kind`} className="text-sm font-medium">
            Provider
          </label>
          <select
            id={`${props.id}-kind`}
            className="input"
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as ProviderKind)}
          >
            {PROVIDER_KINDS.map((k) => (
              <option key={k} value={k}>
                {PROVIDER_PRESETS[k].label}
              </option>
            ))}
          </select>
        </div>
      )}
      <TextField
        name="label"
        label="Name"
        defaultValue={props.existing?.label ?? preset.label}
        autoComplete="off"
        error={errors.label}
      />
      <TextField
        name="apiKey"
        label={props.existing ? "New API key" : "API key"}
        type="password"
        autoComplete="off"
        placeholder={props.existing ? "Leave blank to keep the current key" : preset.keyPlaceholder}
        error={errors.apiKey}
        hint={
          props.existing ? (
            <>Current key: {props.existing.keyHint ?? "none"}</>
          ) : preset.keyHelpUrl ? (
            <>
              Stored encrypted and never shown again. <a href={preset.keyHelpUrl}>Get your {preset.label} key</a>.
            </>
          ) : (
            "Stored encrypted and never shown again."
          )
        }
      />
      {(errors.form || props.serverError) && (
        <p role="alert" className="m-0 text-sm text-danger">
          {errors.form ?? props.serverError}
        </p>
      )}
    </form>
  );
}

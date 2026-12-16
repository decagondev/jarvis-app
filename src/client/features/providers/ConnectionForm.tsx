import { type FormEvent, useId, useState } from "react";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind, type Transport } from "../../../shared/providers/presets";
import {
  type ConnectionView,
  type CreateConnectionInput,
  createConnectionSchema,
  parseHeaderLines,
  type UpdateConnectionInput,
  updateConnectionSchema,
} from "../../../shared/validators/connections";
import { TextField } from "../../components/TextField";

type Field = "kind" | "label" | "apiKey" | "baseUrl" | "headers" | "transport" | "form";
type Errors = Partial<Record<Field, string>>;

export type ConnectionFormValues =
  { mode: "create"; input: CreateConnectionInput } | { mode: "edit"; input: UpdateConnectionInput };

const fieldOf = (path: PropertyKey[]): Field => {
  const head = String(path[0] ?? "form");
  return (["kind", "label", "apiKey", "baseUrl", "headers", "transport"].includes(head) ? head : "form") as Field;
};

/**
 * Add or edit a connection. Renders from the shared preset data (key optional, base URL, extra headers),
 * so a new provider needs no edits here. Secrets are write-only: an existing key shows only as its hint.
 */
export function ConnectionForm(props: {
  id: string;
  existing?: ConnectionView;
  onSubmit: (values: ConnectionFormValues) => void;
  serverError?: { field?: string; message: string };
}) {
  const [errors, setErrors] = useState<Errors>({});
  const [kind, setKind] = useState<ProviderKind>(props.existing?.kind ?? PROVIDER_KINDS[0]);
  const preset = PROVIDER_PRESETS[kind];
  const headersId = useId();
  const existing = props.existing;
  const [transport, setTransport] = useState<Transport>(existing?.transport ?? "server");
  const browser = transport === "browser";
  const takesHeaders = preset.allowHeaders && !browser;

  const fail = (issues: { path: PropertyKey[]; message: string }[]) => {
    const next: Errors = {};
    for (const issue of issues) next[fieldOf(issue.path)] ??= issue.message;
    setErrors(next);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const blank = (v: string | undefined) => (v?.trim() ? v.trim() : undefined);
    let headers: Record<string, string> | undefined;
    if (takesHeaders && data.headers !== undefined) {
      const parsed = parseHeaderLines(data.headers);
      if ("error" in parsed) return setErrors({ headers: parsed.error });
      headers = parsed.headers;
    }

    if (existing) {
      // A blank headers box keeps the stored headers; the checkbox removes them.
      const nextHeaders =
        data.clearHeaders === "on" ? {} : headers && Object.keys(headers).length > 0 ? headers : undefined;
      const input = {
        label: data.label === existing.label ? undefined : data.label,
        apiKey: blank(data.apiKey),
        clearKey: data.clearKey === "on" ? (true as const) : undefined,
        baseUrl:
          preset.baseUrl === "required" && blank(data.baseUrl) !== existing.baseUrl ? blank(data.baseUrl) : undefined,
        headers: nextHeaders,
      };
      const parsed = updateConnectionSchema.safeParse(input);
      if (!parsed.success) {
        fail(parsed.error.issues);
        if (parsed.error.issues.some((i) => i.message === "Nothing to update")) {
          setErrors({ form: "Nothing has changed." });
        }
        return;
      }
      setErrors({});
      return props.onSubmit({ mode: "edit", input: parsed.data });
    }

    const parsed = createConnectionSchema.safeParse({
      kind,
      label: data.label,
      apiKey: blank(data.apiKey),
      baseUrl: preset.baseUrl === "required" ? blank(data.baseUrl) : undefined,
      headers: headers && Object.keys(headers).length > 0 ? headers : undefined,
      transport: preset.transports.length > 1 ? transport : undefined,
    });
    if (!parsed.success) return fail(parsed.error.issues);
    setErrors({});
    props.onSubmit({ mode: "create", input: parsed.data });
  };

  const server = props.serverError;
  const errorFor = (f: Field) => errors[f] ?? (server?.field === f ? server.message : undefined);
  const formError = errors.form ?? (server && !server.field ? server.message : undefined);

  const keyHint = existing ? (
    <>Current key: {existing.keyHint ?? "none"}. Leave blank to keep it.</>
  ) : preset.keyHelpUrl ? (
    <>
      Stored encrypted and never shown again. <a href={preset.keyHelpUrl}>Get your {preset.label} key</a>.
    </>
  ) : (
    "Stored encrypted and never shown again."
  );

  return (
    <form id={props.id} noValidate onSubmit={submit} className="flex flex-col gap-4">
      {!existing && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${props.id}-kind`} className="text-sm font-medium">
            Provider
          </label>
          <select
            id={`${props.id}-kind`}
            className="input"
            name="kind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ProviderKind);
              setTransport("server");
              setErrors({});
            }}
          >
            {PROVIDER_KINDS.map((k) => (
              <option key={k} value={k}>
                {PROVIDER_PRESETS[k].label}
              </option>
            ))}
          </select>
        </div>
      )}
      {!existing && preset.transports.length > 1 && (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-sm font-medium">Where Jarvis calls it from</legend>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="transport"
              value="server"
              checked={!browser}
              onChange={() => setTransport("server")}
            />
            <span>Through the server (a public or tunnelled address)</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="transport"
              value="browser"
              checked={browser}
              onChange={() => setTransport("browser")}
            />
            <span>From this browser (a server on this computer or your network)</span>
          </label>
        </fieldset>
      )}
      {(browser ? preset.browserHelp : preset.help) && (
        <p className="m-0 text-sm text-muted">
          {browser ? preset.browserHelp : preset.help}
          {preset.guideUrl && (
            <>
              {" "}
              <a href={preset.guideUrl} target="_blank" rel="noreferrer">
                Setup guide
              </a>
              .
            </>
          )}
        </p>
      )}
      <TextField
        key={`label-${kind}`}
        name="label"
        label="Name"
        defaultValue={existing?.label ?? preset.label}
        autoComplete="off"
        error={errorFor("label")}
      />
      {preset.baseUrl === "required" && (
        <TextField
          name="baseUrl"
          label="Base URL"
          type="url"
          autoComplete="off"
          key={`baseUrl-${kind}-${transport}`}
          defaultValue={existing?.baseUrl ?? ""}
          placeholder={browser ? preset.browserBaseUrl : preset.defaultBaseUrl}
          hint={
            browser
              ? "This browser calls it directly, so http://localhost works. The server never calls it."
              : "Must be a public https:// address."
          }
          error={errorFor("baseUrl")}
        />
      )}
      {!browser && (
        <TextField
          name="apiKey"
          label={`${existing ? "New API key" : "API key"}${preset.keyRequired ? "" : " (optional)"}`}
          type="password"
          autoComplete="off"
          placeholder={existing ? "Leave blank to keep the current key" : preset.keyPlaceholder}
          error={errorFor("apiKey")}
          hint={keyHint}
        />
      )}
      {!browser && existing && !preset.keyRequired && existing.keyHint && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="clearKey" />
          Remove the stored key
        </label>
      )}
      {takesHeaders && (
        <div className="flex flex-col gap-1">
          <label htmlFor={headersId} className="text-sm font-medium">
            Extra headers (optional)
          </label>
          <textarea
            id={headersId}
            name="headers"
            className="input min-h-20 font-mono text-sm"
            placeholder="X-Api-Token: value"
            aria-describedby={`${headersId}-hint${errorFor("headers") ? ` ${headersId}-error` : ""}`}
            aria-invalid={errorFor("headers") ? true : undefined}
          />
          <p id={`${headersId}-hint`} className="m-0 text-sm text-muted">
            One "Name: value" per line. Stored encrypted.
            {existing && existing.headerNames.length > 0
              ? ` Current: ${existing.headerNames.join(", ")}. Leave blank to keep them.`
              : ""}
          </p>
          {existing && existing.headerNames.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="clearHeaders" />
              Remove the extra headers
            </label>
          )}
          {errorFor("headers") && (
            <p id={`${headersId}-error`} className="m-0 text-sm text-danger">
              {errorFor("headers")}
            </p>
          )}
        </div>
      )}
      {formError && (
        <p role="alert" className="m-0 text-sm text-danger">
          {formError}
        </p>
      )}
    </form>
  );
}

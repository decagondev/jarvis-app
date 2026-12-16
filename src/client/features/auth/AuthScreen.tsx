import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { signInSchema, signUpSchema } from "../../../shared/validators/auth";
import { useAuthService } from "./AuthServiceContext";
import { useRefreshSession } from "./useSession";

type Mode = "sign-in" | "sign-up";
type Field = "name" | "email" | "password";
type Errors = Partial<Record<Field, string>>;

function FormField(props: {
  name: Field;
  label: string;
  type: string;
  autoComplete: string;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  const describedBy = [props.hint && `${id}-hint`, props.error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {props.label}
      </label>
      <input
        id={id}
        className="input"
        name={props.name}
        type={props.type}
        autoComplete={props.autoComplete}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
      />
      {props.hint && (
        <p id={`${id}-hint`} className="m-0 text-sm text-muted">
          {props.hint}
        </p>
      )}
      {props.error && (
        <p id={`${id}-error`} className="m-0 text-sm text-danger">
          {props.error}
        </p>
      )}
    </div>
  );
}

/** Sign in or create an account. Validation runs client-side first with the same schemas the server rules mirror. */
export function AuthScreen() {
  const auth = useAuthService();
  const refreshSession = useRefreshSession();
  const config = useQuery({ queryKey: ["config"], queryFn: () => auth.getConfig() });
  const signupOpen = config.data?.signupOpen ?? false;
  const [mode, setMode] = useState<Mode>("sign-in");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const activeMode: Mode = signupOpen ? mode : "sign-in";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const parsed = activeMode === "sign-up" ? signUpSchema.safeParse(data) : signInSchema.safeParse(data);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Field;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const result =
        activeMode === "sign-up"
          ? await auth.signUp(parsed.data as Parameters<typeof auth.signUp>[0])
          : await auth.signIn(parsed.data);
      if (result.error) setFormError(result.error);
      else await refreshSession();
    } catch {
      setFormError("Jarvis could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const switchMode = (next: Mode) => {
    setMode(next);
    setErrors({});
    setFormError(null);
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-4 text-ink">
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-jv">
        <div className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="size-8" />
          <p className="m-0 text-lg font-semibold">Jarvis</p>
        </div>
        <h1 className="m-0 text-xl font-semibold">{activeMode === "sign-up" ? "Create your account" : "Sign in"}</h1>
        {formError && (
          <p role="alert" className="m-0 rounded-md border border-danger p-3 text-sm text-danger">
            {formError}
          </p>
        )}
        <form key={activeMode} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {activeMode === "sign-up" && (
            <FormField name="name" label="Name" type="text" autoComplete="name" error={errors.name} />
          )}
          <FormField name="email" label="Email" type="email" autoComplete="email" error={errors.email} />
          <FormField
            name="password"
            label="Password"
            type="password"
            autoComplete={activeMode === "sign-up" ? "new-password" : "current-password"}
            error={errors.password}
            hint={activeMode === "sign-up" ? "At least 10 characters." : undefined}
          />
          <button type="submit" className="btn justify-center" disabled={busy}>
            {busy ? "Please wait…" : activeMode === "sign-up" ? "Create account" : "Sign in"}
          </button>
        </form>
        {signupOpen ? (
          <p>
            {activeMode === "sign-in" ? "New here? " : "Already have an account? "}
            <button
              type="button"
              className="link-button"
              onClick={() => switchMode(activeMode === "sign-in" ? "sign-up" : "sign-in")}
            >
              {activeMode === "sign-in" ? "Create an account" : "Sign in instead"}
            </button>
          </p>
        ) : (
          config.data && <p className="m-0 text-sm text-muted">Sign-up is closed on this Jarvis.</p>
        )}
      </div>
    </main>
  );
}

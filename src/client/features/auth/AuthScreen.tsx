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
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        name={props.name}
        type={props.type}
        autoComplete={props.autoComplete}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
      />
      {props.hint && (
        <p id={`${id}-hint`} className="hint">
          {props.hint}
        </p>
      )}
      {props.error && (
        <p id={`${id}-error`} className="field-error">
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
    <main className="auth">
      <h1>Jarvis</h1>
      <h2>{activeMode === "sign-up" ? "Create your account" : "Sign in"}</h2>
      {formError && (
        <p role="alert" className="form-error">
          {formError}
        </p>
      )}
      <form key={activeMode} onSubmit={onSubmit} noValidate>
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
        <button type="submit" disabled={busy}>
          {busy ? "Please wait…" : activeMode === "sign-up" ? "Create account" : "Sign in"}
        </button>
      </form>
      {signupOpen ? (
        <p>
          {activeMode === "sign-in" ? "New here? " : "Already have an account? "}
          <button
            type="button"
            className="link"
            onClick={() => switchMode(activeMode === "sign-in" ? "sign-up" : "sign-in")}
          >
            {activeMode === "sign-in" ? "Create an account" : "Sign in instead"}
          </button>
        </p>
      ) : (
        config.data && <p className="hint">Sign-up is closed on this Jarvis.</p>
      )}
    </main>
  );
}

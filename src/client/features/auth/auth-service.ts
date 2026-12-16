import { createAuthClient } from "better-auth/client";
import type { SignInInput, SignUpInput } from "../../../shared/validators/auth";
import { api } from "../../lib/api";

export type SessionUser = { id: string; name: string; email: string; image: string | null };
export type AuthResult = { error?: string; code?: string };

/** What the UI needs from authentication. Screens depend on this interface, never on Better Auth directly. */
export interface AuthService {
  getSession(): Promise<SessionUser | null>;
  getConfig(): Promise<{ signupOpen: boolean }>;
  signIn(input: SignInInput): Promise<AuthResult>;
  signUp(input: SignUpInput): Promise<AuthResult>;
  signOut(): Promise<void>;
}

const FRIENDLY: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
  USER_ALREADY_EXISTS: "An account with that email already exists. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with that email already exists. Sign in instead.",
  SIGNUP_CLOSED: "Sign-up is closed on this Jarvis.",
};

function toResult(error: { code?: string; message?: string } | null | undefined): AuthResult {
  if (!error) return {};
  return {
    code: error.code,
    error: (error.code && FRIENDLY[error.code]) || error.message || "Something went wrong. Try again.",
  };
}

/** The real implementation: Better Auth's client for sign-in/out, the typed API for session and config. */
export function createBetterAuthService(): AuthService {
  const client = createAuthClient({ basePath: "/api/auth" });
  return {
    async getSession() {
      const res = await api.api.me.$get();
      if (res.status === 401) return null;
      if (!res.ok) throw new Error(`Session check failed (${res.status})`);
      return (await res.json()).user;
    },
    async getConfig() {
      const res = await api.api.config.$get();
      if (!res.ok) throw new Error(`Config failed (${res.status})`);
      return res.json();
    },
    async signIn(input) {
      const { error } = await client.signIn.email(input);
      return toResult(error);
    },
    async signUp(input) {
      const { error } = await client.signUp.email(input);
      return toResult(error);
    },
    async signOut() {
      await client.signOut();
    },
  };
}

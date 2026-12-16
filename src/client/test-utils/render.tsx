import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { AuthServiceProvider } from "../features/auth/AuthServiceContext";
import type { AuthService, SessionUser } from "../features/auth/auth-service";

export const ADA: SessionUser = { id: "u1", name: "Ada", email: "ada@example.com", image: null };

/** A fake AuthService that keeps a session in memory, so screens can be tested without a server. */
export function fakeAuthService(opts: { user?: SessionUser | null; signupOpen?: boolean } = {}) {
  let current: SessionUser | null = opts.user ?? null;
  const service = {
    getSession: vi.fn(async () => current),
    getConfig: vi.fn(async () => ({ signupOpen: opts.signupOpen ?? true })),
    signIn: vi.fn(async (input: { email: string }) => {
      current = { ...ADA, email: input.email };
      return {};
    }),
    signUp: vi.fn(async (input: { name: string; email: string }) => {
      current = { ...ADA, name: input.name, email: input.email };
      return {};
    }),
    signOut: vi.fn(async () => {
      current = null;
    }),
  } satisfies AuthService;
  return service;
}

export function renderWithProviders(ui: ReactElement, service: AuthService = fakeAuthService()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AuthServiceProvider service={service}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </AuthServiceProvider>,
  );
}

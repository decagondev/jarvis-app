import type { D1Database } from "@cloudflare/workers-types";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { AiLike } from "./adapters/workers-ai/stt";
import type { Container } from "./container";
import type * as schema from "./db/schema";

export type Bindings = {
  DB: D1Database;
  /** Signs session cookies. Worker secret in production, `.dev.vars` locally. */
  BETTER_AUTH_SECRET: string;
  /** Public origin of the app, e.g. https://jarvis.tomtarpeydev.workers.dev */
  BETTER_AUTH_URL: string;
  /** "false" closes public sign-up; anything else (or unset) leaves it open. */
  SIGNUP_OPEN?: string;
  /** 32 random bytes, base64. Seals provider API keys (ADR-0003). Worker secret, never committed. */
  VAULT_KEY?: string;
  /** Version number of VAULT_KEY, for rotation. Defaults to 1. */
  VAULT_KEY_VERSION?: string;
  /** Only while `pnpm vault:rotate` runs (S27): the new key, its version, and the token for /api/admin/vault. */
  VAULT_KEY_NEXT?: string;
  VAULT_KEY_NEXT_VERSION?: string;
  VAULT_ROTATE_TOKEN?: string;
  /** "true" lets http:// and private/local base URLs through the SSRF guard. Local development only. */
  ALLOW_PRIVATE_BASE_URLS?: string;
  /** Workers AI binding: keyless speech-to-text (S14). Absent in tests unless a fake is given. */
  AI?: AiLike;
  /** Brave Search API key: set it (a Worker secret) to offer the web search tool (S25). Never returned or logged. */
  BRAVE_SEARCH_KEY?: string;
};

export type AuthUser = { id: string; name: string; email: string; image: string | null };

export type Db = DrizzleD1Database<typeof schema>;

export type Variables = {
  db: Db;
  user: AuthUser | null;
  container: Container;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: Variables;
};

/** Variables after `requireUser` has run: the user is known. */
export type AuthedEnv = AppEnv & { Variables: Variables & { user: AuthUser } };

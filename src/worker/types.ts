import type { D1Database } from "@cloudflare/workers-types";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type * as schema from "./db/schema";

export type Bindings = {
  DB: D1Database;
  /** Signs session cookies. Worker secret in production, `.dev.vars` locally. */
  BETTER_AUTH_SECRET: string;
  /** Public origin of the app, e.g. https://jarvis.tomtarpeydev.workers.dev */
  BETTER_AUTH_URL: string;
  /** "false" closes public sign-up; anything else (or unset) leaves it open. */
  SIGNUP_OPEN?: string;
};

export type AuthUser = { id: string; name: string; email: string; image: string | null };

export type Db = DrizzleD1Database<typeof schema>;

export type Variables = {
  db: Db;
  user: AuthUser | null;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: Variables;
};

/** Variables after `requireUser` has run: the user is known. */
export type AuthedEnv = AppEnv & { Variables: Variables & { user: AuthUser } };

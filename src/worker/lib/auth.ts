import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import * as schema from "../db/schema";
import type { Bindings, Db } from "../types";

export const SIGNUP_CLOSED_MESSAGE = "Sign-up is closed on this Jarvis.";

export const isSignupOpen = (env: Pick<Bindings, "SIGNUP_OPEN">) => env.SIGNUP_OPEN?.trim().toLowerCase() !== "false";

/**
 * Builds Better Auth for one request, on that request's D1 (never at module scope: RISK-01).
 * Cookies: HttpOnly and SameSite=Lax by default; Secure whenever the app URL is https.
 */
export function createAuth(env: Bindings, db: Db) {
  const baseURL = env.BETTER_AUTH_URL || "http://localhost:5173";
  return betterAuth({
    appName: "Jarvis",
    baseURL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    advanced: { useSecureCookies: baseURL.startsWith("https://") },
    trustedOrigins: [baseURL, "http://localhost:5173", "http://127.0.0.1:5173"],
    hooks: {
      // The sign-up gate runs before anything is written.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email" && !isSignupOpen(env)) {
          throw new APIError("FORBIDDEN", { message: SIGNUP_CLOSED_MESSAGE, code: "SIGNUP_CLOSED" });
        }
      }),
    },
  });
}

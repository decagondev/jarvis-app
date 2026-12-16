import { Hono } from "hono";
import { isSignupOpen } from "../../lib/auth";
import type { AppEnv, AuthedEnv } from "../../types";

/** Public: what the sign-in screen needs to know before anyone is signed in. */
export const configRoutes = new Hono<AppEnv>().get("/", (c) => c.json({ signupOpen: isSignupOpen(c.env) }));

/** The signed-in user (requireUser has already run for this path). */
export const meRoutes = new Hono<AuthedEnv>().get("/", (c) => c.json({ user: c.get("user") }));

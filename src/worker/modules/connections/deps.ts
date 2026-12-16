import type { Context } from "hono";
import type { AuthedEnv } from "../../types";
import { connectionsRepo } from "./connections.repo";
import type { ConnectionsDeps } from "./connections.service";

/** Honoured only when the app itself runs on localhost, so a stray production variable cannot open the guard. */
export function allowPrivateBaseUrls(env: AuthedEnv["Bindings"]) {
  if (env.ALLOW_PRIVATE_BASE_URLS !== "true") return false;
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(env.BETTER_AUTH_URL).hostname);
  } catch {
    return false;
  }
}

/** Everything the connections service needs, from this request. */
export const connectionDeps = (c: Context<AuthedEnv>): ConnectionsDeps => {
  const container = c.get("container");
  return {
    repo: connectionsRepo(c.get("db")),
    vault: container.vault,
    providers: container.providers,
    adapterDeps: { fetch: container.fetch, appOrigin: c.env.BETTER_AUTH_URL },
    allowPrivateBaseUrls: allowPrivateBaseUrls(c.env),
  };
};

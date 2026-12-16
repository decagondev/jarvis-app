import { zValidator } from "@hono/zod-validator";
import type { Context } from "hono";
import { Hono } from "hono";
import { createConnectionSchema, updateConnectionSchema } from "../../../shared/validators/connections";
import { VaultConfigError, VaultOpenError } from "../../adapters/vault/aes-gcm-vault";
import type { AuthedEnv } from "../../types";
import { connectionsRepo } from "./connections.repo";
import { ConnectionInputError, connectionsService } from "./connections.service";

/** Honoured only when the app itself runs on localhost, so a stray production variable cannot open the guard. */
export function allowPrivateBaseUrls(env: AuthedEnv["Bindings"]) {
  if (env.ALLOW_PRIVATE_BASE_URLS !== "true") return false;
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(env.BETTER_AUTH_URL).hostname);
  } catch {
    return false;
  }
}

const service = (c: Context<AuthedEnv>) => {
  const container = c.get("container");
  return connectionsService({
    repo: connectionsRepo(c.get("db")),
    vault: container.vault,
    providers: container.providers,
    adapterDeps: { fetch: container.fetch, appOrigin: c.env.BETTER_AUTH_URL },
    allowPrivateBaseUrls: allowPrivateBaseUrls(c.env),
  });
};

const notFound = (c: Context<AuthedEnv>) => c.json({ error: "not_found" as const }, 404);

/** Provider connections: thin routes over the service; keys go in, only masked hints come out. */
export const connectionsRoutes = new Hono<AuthedEnv>()
  .onError((err, c) => {
    if (err instanceof VaultConfigError) {
      console.error("vault is not configured");
      return c.json({ error: "vault_not_configured" as const }, 503);
    }
    if (err instanceof ConnectionInputError) {
      return c.json({ error: "invalid_input" as const, field: err.field, message: err.message }, 400);
    }
    if (err instanceof VaultOpenError) return c.json({ error: "key_unreadable" as const }, 409);
    throw err;
  })
  .get("/", async (c) => c.json(await service(c).list(c.get("user").id), 200))
  .post("/", zValidator("json", createConnectionSchema), async (c) =>
    c.json(await service(c).create(c.get("user").id, c.req.valid("json")), 201),
  )
  .patch("/:id", zValidator("json", updateConnectionSchema), async (c) => {
    const view = await service(c).update(c.get("user").id, c.req.param("id"), c.req.valid("json"));
    return view ? c.json(view, 200) : notFound(c);
  })
  .delete("/:id", async (c) =>
    (await service(c).remove(c.get("user").id, c.req.param("id"))) ? c.body(null, 204) : notFound(c),
  )
  .post("/:id/test", async (c) => {
    const result = await service(c).test(c.get("user").id, c.req.param("id"), c.req.raw.signal);
    return result ? c.json(result, 200) : notFound(c);
  });

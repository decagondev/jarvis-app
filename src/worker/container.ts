import type { SecretVault } from "../shared/ports/vault";
import type { WebAccess } from "../shared/ports/web";
import type { FetchLike } from "./adapters/openai-compatible/tester";
import { vaultFromEnv } from "./adapters/vault/aes-gcm-vault";
import { createWebAccess } from "./adapters/web";
import { allowPrivateBaseUrls } from "./modules/connections/deps";
import { createProviderRegistry, type ProviderRegistry } from "./providers/registry";
import { createSpeechEngineRegistry, type SpeechDeps, type SpeechEngineRegistry } from "./speech/registry";
import type { Bindings } from "./types";

export interface Container {
  /** The vault, built on first use (so routes that never touch secrets work without VAULT_KEY). */
  vault(): SecretVault;
  providers: ProviderRegistry;
  speech: SpeechEngineRegistry;
  /** What speech adapters need: fetch and, when bound, Workers AI. */
  speechDeps: SpeechDeps;
  fetch: FetchLike;
  /** Web access for the web tools (S25): the guarded page fetch, Open-Meteo and, with a key, search. */
  web: WebAccess;
}

/**
 * Per-request composition root (dependency inversion): wires adapters to ports from this request's
 * bindings. Built by middleware for each request, never at module scope.
 */
export function createContainer(env: Bindings): Container {
  let vault: SecretVault | undefined;
  const fetch: FetchLike = (input, init) => globalThis.fetch(input, init);
  return {
    vault: () => {
      vault ??= vaultFromEnv(env);
      return vault;
    },
    providers: createProviderRegistry(),
    speech: createSpeechEngineRegistry(),
    speechDeps: { fetch, ai: env.AI },
    // Resolved at call time so the platform fetch (or a test stub) is used.
    fetch,
    web: webFromEnv(env, fetch),
  };
}

/** The web tools' access from this request's bindings. */
function webFromEnv(env: Bindings, fetch: FetchLike): WebAccess {
  return createWebAccess({
    fetch,
    allowPrivate: allowPrivateBaseUrls(env),
    searchKey: env.BRAVE_SEARCH_KEY || undefined,
  });
}

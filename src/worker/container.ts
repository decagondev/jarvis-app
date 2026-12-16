import type { SecretVault } from "../shared/ports/vault";
import type { FetchLike } from "./adapters/openai-compatible/tester";
import { vaultFromEnv } from "./adapters/vault/aes-gcm-vault";
import { createProviderRegistry, type ProviderRegistry } from "./providers/registry";
import type { Bindings } from "./types";

export interface Container {
  /** The vault, built on first use (so routes that never touch secrets work without VAULT_KEY). */
  vault(): SecretVault;
  providers: ProviderRegistry;
  fetch: FetchLike;
}

/**
 * Per-request composition root (dependency inversion): wires adapters to ports from this request's
 * bindings. Built by middleware for each request, never at module scope.
 */
export function createContainer(env: Bindings): Container {
  let vault: SecretVault | undefined;
  return {
    vault: () => {
      vault ??= vaultFromEnv(env);
      return vault;
    },
    providers: createProviderRegistry(),
    // Resolved at call time so the platform fetch (or a test stub) is used.
    fetch: (input, init) => globalThis.fetch(input, init),
  };
}

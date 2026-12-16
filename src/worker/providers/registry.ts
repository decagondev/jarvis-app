import type { ConnectionTester } from "../../shared/ports/connection-tester";
import { PROVIDER_PRESETS, type ProviderKind, type ProviderPresetInfo } from "../../shared/providers/presets";
import { createOpenAICompatibleTester, type FetchLike } from "../adapters/openai-compatible/tester";

/** A connection with its key opened, alive only for the current request. Never log or return it. */
export type ResolvedConnection = {
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string | null;
  extraHeaders: Record<string, string>;
};

export type AdapterDeps = { fetch: FetchLike };

export interface ProviderPreset extends ProviderPresetInfo {
  createTester(conn: ResolvedConnection, deps: AdapterDeps): ConnectionTester;
}

export interface ProviderRegistry {
  get(kind: ProviderKind): ProviderPreset;
  list(): ProviderPreset[];
}

const openAICompatible = (info: ProviderPresetInfo): ProviderPreset => ({
  ...info,
  createTester: (conn, deps) =>
    createOpenAICompatibleTester({
      baseUrl: conn.baseUrl,
      apiKey: conn.apiKey,
      extraHeaders: conn.extraHeaders,
      fetch: deps.fetch,
    }),
});

/** Kind → preset + adapter factories. Adding a provider is a registration here, not a `switch` (open/closed). */
export function createProviderRegistry(): ProviderRegistry {
  const presets = new Map<ProviderKind, ProviderPreset>([["openai", openAICompatible(PROVIDER_PRESETS.openai)]]);
  return {
    get(kind) {
      const preset = presets.get(kind);
      if (!preset) throw new Error(`Unknown provider kind: ${kind}`);
      return preset;
    },
    list: () => [...presets.values()],
  };
}

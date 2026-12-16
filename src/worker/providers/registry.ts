import type { ConnectionTester } from "../../shared/ports/connection-tester";
import { PROVIDER_PRESETS, type ProviderKind, type ProviderPresetInfo } from "../../shared/providers/presets";
import { createAnthropicTester } from "../adapters/anthropic/tester";
import type { FetchLike } from "../adapters/http/test-request";
import { createOpenAICompatibleTester } from "../adapters/openai-compatible/tester";

/** A connection with its secrets opened, alive only for the current request. Never log or return it. */
export type ResolvedConnection = {
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string | null;
  extraHeaders: Record<string, string>;
};

/** `appOrigin` identifies Jarvis to providers that ask for it (OpenRouter attribution headers). */
export type AdapterDeps = { fetch: FetchLike; appOrigin: string };

export interface ProviderPreset extends ProviderPresetInfo {
  createTester(conn: ResolvedConnection, deps: AdapterDeps): ConnectionTester;
}

export interface ProviderRegistry {
  get(kind: ProviderKind): ProviderPreset;
  list(): ProviderPreset[];
}

/** One adapter family for five providers: quirks (test path, fixed headers) live here, not in `if (kind)`. */
const openAICompatible = (
  info: ProviderPresetInfo,
  quirks: { testPath?: string; headers?: (deps: AdapterDeps) => Record<string, string> } = {},
): ProviderPreset => ({
  ...info,
  createTester: (conn, deps) =>
    createOpenAICompatibleTester({
      baseUrl: conn.baseUrl,
      apiKey: conn.apiKey,
      extraHeaders: { ...quirks.headers?.(deps), ...conn.extraHeaders },
      testPath: quirks.testPath,
      fetch: deps.fetch,
    }),
});

const anthropic = (info: ProviderPresetInfo): ProviderPreset => ({
  ...info,
  createTester: (conn, deps) =>
    createAnthropicTester({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, fetch: deps.fetch }),
});

/** Kind → preset + adapter factories. Adding a provider is a registration here, not a `switch` (open/closed). */
export function createProviderRegistry(): ProviderRegistry {
  const p = PROVIDER_PRESETS;
  const presets: Record<ProviderKind, ProviderPreset> = {
    openai: openAICompatible(p.openai),
    anthropic: anthropic(p.anthropic),
    openrouter: openAICompatible(p.openrouter, {
      testPath: "/key",
      headers: (deps) => ({ "HTTP-Referer": deps.appOrigin, "X-Title": "Jarvis" }),
    }),
    groq: openAICompatible(p.groq),
    xai: openAICompatible(p.xai),
    ollama: openAICompatible(p.ollama),
    custom: openAICompatible(p.custom),
  };
  return {
    get(kind) {
      const preset = presets[kind];
      if (!preset) throw new Error(`Unknown provider kind: ${kind}`);
      return preset;
    },
    list: () => Object.values(presets),
  };
}

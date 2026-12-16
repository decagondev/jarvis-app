import { createOllamaCatalog } from "../../shared/llm/ollama/catalog";
import { createOpenAICompatibleCatalog, OPENAI_NON_CHAT } from "../../shared/llm/openai-compatible/catalog";
import { createOpenAICompatibleChatModel } from "../../shared/llm/openai-compatible/chat";
import type { ChatModel } from "../../shared/ports/chat";
import type { ConnectionTester } from "../../shared/ports/connection-tester";
import type { ModelCatalog } from "../../shared/ports/models";
import { PROVIDER_PRESETS, type ProviderKind, type ProviderPresetInfo } from "../../shared/providers/presets";
import { createAnthropicCatalog } from "../adapters/anthropic/catalog";
import { createAnthropicChatModel } from "../adapters/anthropic/chat";
import { createAnthropicTester } from "../adapters/anthropic/tester";
import { createElevenLabsTester } from "../adapters/elevenlabs/tts";
import type { FetchLike } from "../adapters/http/test-request";
import { createOpenAICompatibleTester } from "../adapters/openai-compatible/tester";
import { createOpenRouterCatalog } from "../adapters/openrouter/catalog";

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
  /** Present when the preset has the `models` capability. */
  createCatalog?(conn: ResolvedConnection, deps: AdapterDeps): ModelCatalog;
  /** Present when the preset has the `chat` capability. */
  createChat?(conn: ResolvedConnection, deps: AdapterDeps): ChatModel;
}

export interface ProviderRegistry {
  get(kind: ProviderKind): ProviderPreset;
  list(): ProviderPreset[];
}

/** One adapter family for five providers: quirks (test path, fixed headers) live here, not in `if (kind)`. */
const openAICompatible = (
  info: ProviderPresetInfo,
  quirks: {
    testPath?: string;
    headers?: (deps: AdapterDeps) => Record<string, string>;
    excludeModels?: RegExp;
    /** False for servers that reject `stream_options` (unknown custom servers). */
    includeUsage?: boolean;
    catalog?: (conn: ResolvedConnection, deps: AdapterDeps, headers: Record<string, string>) => ModelCatalog;
  } = {},
): ProviderPreset => ({
  ...info,
  createChat: (conn, deps) =>
    createOpenAICompatibleChatModel({
      baseUrl: conn.baseUrl,
      apiKey: conn.apiKey,
      extraHeaders: { ...quirks.headers?.(deps), ...conn.extraHeaders },
      includeUsage: quirks.includeUsage ?? true,
      fetch: deps.fetch,
    }),
  createCatalog: (conn, deps) => {
    const headers = { ...quirks.headers?.(deps), ...conn.extraHeaders };
    return quirks.catalog
      ? quirks.catalog(conn, deps, headers)
      : createOpenAICompatibleCatalog({
          baseUrl: conn.baseUrl,
          apiKey: conn.apiKey,
          extraHeaders: headers,
          exclude: quirks.excludeModels,
          fetch: deps.fetch,
        });
  },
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
  createCatalog: (conn, deps) =>
    createAnthropicCatalog({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, fetch: deps.fetch }),
  createChat: (conn, deps) =>
    createAnthropicChatModel({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, fetch: deps.fetch }),
});

/** Kind → preset + adapter factories. Adding a provider is a registration here, not a `switch` (open/closed). */
export function createProviderRegistry(): ProviderRegistry {
  const p = PROVIDER_PRESETS;
  const presets: Record<ProviderKind, ProviderPreset> = {
    openai: openAICompatible(p.openai, { excludeModels: OPENAI_NON_CHAT }),
    anthropic: anthropic(p.anthropic),
    openrouter: openAICompatible(p.openrouter, {
      testPath: "/key",
      headers: (deps) => ({ "HTTP-Referer": deps.appOrigin, "X-Title": "Jarvis" }),
      catalog: (conn, deps, headers) =>
        createOpenRouterCatalog({
          baseUrl: conn.baseUrl,
          apiKey: conn.apiKey,
          extraHeaders: headers,
          fetch: deps.fetch,
        }),
    }),
    groq: openAICompatible(p.groq),
    xai: openAICompatible(p.xai),
    ollama: openAICompatible(p.ollama, {
      catalog: (conn, deps) => createOllamaCatalog({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, fetch: deps.fetch }),
    }),
    // Unknown servers may reject `stream_options`; they simply report no usage.
    custom: openAICompatible(p.custom, { includeUsage: false }),
    // Voices only (interface segregation): a tester, no catalog, no chat. Speech lives in the speech registry.
    elevenlabs: {
      ...p.elevenlabs,
      createTester: (conn, deps) =>
        createElevenLabsTester({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, fetch: deps.fetch }),
    },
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

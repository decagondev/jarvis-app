// Provider presets as plain data, shared by the Worker (adapters are attached in the registry) and the
// client (forms and pickers render from this list, so a new provider needs no UI edits).
// See docs/ARCHITECTURE.md §4.

export const PROVIDER_KINDS = [
  "openai",
  "anthropic",
  "openrouter",
  "groq",
  "xai",
  "ollama",
  "custom",
  "elevenlabs",
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export type ProviderCapability = "chat" | "models" | "stt" | "tts";
export type ProviderAuth = "bearer" | "x-api-key" | "xi-api-key" | "none";
/** fixed: the preset's URL only; required: the user must give one (custom, tunnelled Ollama). */
export type BaseUrlMode = "fixed" | "required";
/** server: the Worker calls the provider. browser: the browser calls it directly (S12, local servers). */
export const TRANSPORTS = ["server", "browser"] as const;
export type Transport = (typeof TRANSPORTS)[number];

export interface ProviderPresetInfo {
  kind: ProviderKind;
  label: string;
  /** Shown as a placeholder when the user must supply the URL. */
  defaultBaseUrl: string;
  baseUrl: BaseUrlMode;
  auth: ProviderAuth;
  keyRequired: boolean;
  /** Whether the user may add their own request headers (custom gateways). */
  allowHeaders: boolean;
  keyHelpUrl?: string;
  keyPlaceholder?: string;
  /** One line of help shown under the form. */
  help?: string;
  capabilities: readonly ProviderCapability[];
  /** Where calls may run from; the first is the default. */
  transports: readonly Transport[];
  /** Placeholder for a browser-direct connection's URL. */
  browserBaseUrl?: string;
  /** Help shown for a browser-direct connection. */
  browserHelp?: string;
  /** A setup guide linked from the form. */
  guideUrl?: string;
}

export const PROVIDER_PRESETS: Record<ProviderKind, ProviderPresetInfo> = {
  openai: {
    kind: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    baseUrl: "fixed",
    auth: "bearer",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-…",
    capabilities: ["chat", "models", "stt", "tts"],
    transports: ["server"],
  },
  anthropic: {
    kind: "anthropic",
    label: "Anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    baseUrl: "fixed",
    auth: "x-api-key",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://console.anthropic.com/settings/keys",
    keyPlaceholder: "sk-ant-…",
    capabilities: ["chat", "models"],
    transports: ["server"],
  },
  openrouter: {
    kind: "openrouter",
    label: "OpenRouter",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    baseUrl: "fixed",
    auth: "bearer",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://openrouter.ai/keys",
    keyPlaceholder: "sk-or-…",
    capabilities: ["chat", "models"],
    transports: ["server"],
  },
  groq: {
    kind: "groq",
    label: "Groq",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    baseUrl: "fixed",
    auth: "bearer",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://console.groq.com/keys",
    keyPlaceholder: "gsk_…",
    capabilities: ["chat", "models", "stt", "tts"],
    transports: ["server"],
  },
  xai: {
    kind: "xai",
    label: "xAI Grok",
    defaultBaseUrl: "https://api.x.ai/v1",
    baseUrl: "fixed",
    auth: "bearer",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://console.x.ai",
    keyPlaceholder: "xai-…",
    capabilities: ["chat", "models"],
    transports: ["server"],
  },
  ollama: {
    kind: "ollama",
    label: "Ollama",
    defaultBaseUrl: "https://ollama.example.com/v1",
    baseUrl: "required",
    auth: "bearer",
    keyRequired: false,
    allowHeaders: false,
    help: "Through the server: a public or tunnelled https:// address for Ollama (for example a Cloudflare Tunnel).",
    guideUrl: "https://github.com/decagondev/jarvis-app/blob/main/docs/OLLAMA.md",
    capabilities: ["chat", "models"],
    transports: ["server", "browser"],
    browserBaseUrl: "http://localhost:11434/v1",
    browserHelp:
      "This browser calls Ollama directly, so it works with Ollama on this computer. Start Ollama with OLLAMA_ORIGINS set to this site's address. No key is stored.",
  },
  custom: {
    kind: "custom",
    label: "Custom (OpenAI-compatible)",
    defaultBaseUrl: "https://llm.example.com/v1",
    baseUrl: "required",
    auth: "bearer",
    keyRequired: false,
    allowHeaders: true,
    help: "Any server that speaks the OpenAI chat completions API. The key, if given, is sent as a bearer token.",
    guideUrl: "https://github.com/decagondev/jarvis-app/blob/main/docs/OLLAMA.md#other-local-servers",
    capabilities: ["chat", "models"],
    transports: ["server", "browser"],
    browserBaseUrl: "http://localhost:8080/v1",
    browserHelp:
      "This browser calls the server directly (for example LM Studio or llama.cpp on this computer). It must allow this site in its CORS settings. No key is stored.",
  },
  elevenlabs: {
    kind: "elevenlabs",
    label: "ElevenLabs",
    defaultBaseUrl: "https://api.elevenlabs.io/v1",
    baseUrl: "fixed",
    auth: "xi-api-key",
    keyRequired: true,
    allowHeaders: false,
    keyHelpUrl: "https://elevenlabs.io/app/settings/api-keys",
    keyPlaceholder: "sk_…",
    help: "Voices only: ElevenLabs speaks Jarvis's replies but cannot chat.",
    capabilities: ["tts"],
    transports: ["server"],
  },
};

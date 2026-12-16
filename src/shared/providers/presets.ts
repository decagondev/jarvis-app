// Provider presets as plain data, shared by the Worker (adapters are attached in the registry) and the
// client (forms and pickers render from this list, so a new provider needs no UI edits).
// See docs/ARCHITECTURE.md §4.

export const PROVIDER_KINDS = ["openai", "anthropic", "openrouter", "groq", "xai", "ollama", "custom"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export type ProviderCapability = "chat" | "models" | "stt" | "tts";
export type ProviderAuth = "bearer" | "x-api-key" | "xi-api-key" | "none";
/** fixed: the preset's URL only; required: the user must give one (custom, tunnelled Ollama). */
export type BaseUrlMode = "fixed" | "required";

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
    capabilities: ["chat", "models", "stt"],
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
  },
  ollama: {
    kind: "ollama",
    label: "Ollama",
    defaultBaseUrl: "https://ollama.example.com/v1",
    baseUrl: "required",
    auth: "bearer",
    keyRequired: false,
    allowHeaders: false,
    help: "The server can only reach a public or tunnelled Ollama URL (for example a Cloudflare Tunnel). Calling Ollama on this computer directly from the browser arrives in S12.",
    capabilities: ["chat", "models"],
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
    capabilities: ["chat", "models"],
  },
};

// Provider presets as plain data, shared by the Worker (adapters are attached in the registry) and the
// client (forms and pickers render from this list, so a new provider needs no UI edits).
// See docs/ARCHITECTURE.md §4. More kinds arrive in S07.

export const PROVIDER_KINDS = ["openai"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export type ProviderCapability = "chat" | "models" | "stt" | "tts";
export type ProviderAuth = "bearer" | "x-api-key" | "xi-api-key" | "none";

export interface ProviderPresetInfo {
  kind: ProviderKind;
  label: string;
  defaultBaseUrl: string;
  auth: ProviderAuth;
  keyRequired: boolean;
  /** Where users get a key, shown next to the key field. */
  keyHelpUrl?: string;
  keyPlaceholder?: string;
  capabilities: readonly ProviderCapability[];
}

export const PROVIDER_PRESETS: Record<ProviderKind, ProviderPresetInfo> = {
  openai: {
    kind: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    auth: "bearer",
    keyRequired: true,
    keyHelpUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-…",
    capabilities: ["chat", "models", "stt", "tts"],
  },
};

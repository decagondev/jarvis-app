// An assistant on top of the user's settings (S22): its overrides win, nulls inherit. Used by the chat and speech
// routes on the server and by the voice controls in the page, so both always agree.
import type { Settings } from "../validators/settings";
import { DEFAULT_SYSTEM_PROMPT } from "./defaults";

export type AssistantOverrides = {
  systemPrompt: string;
  temperature: number | null;
  connectionId: string | null;
  modelId: string | null;
  sttEngine: Settings["sttEngine"] | null;
  sttConnectionId: string | null;
  ttsEngine: Settings["ttsEngine"] | null;
  ttsConnectionId: string | null;
  ttsVoice: string | null;
  wakeWord: boolean | null;
  /** Speaking speed (S42); null or absent follows the settings. */
  speechRate?: number | null;
};

export function applyAssistant(settings: Settings, a: AssistantOverrides | null | undefined): Settings {
  if (!a) return settings;
  const s = { ...settings };
  if (a.connectionId) {
    s.defaultConnectionId = a.connectionId;
    s.defaultModelId = a.modelId;
  }
  if (a.sttEngine) {
    s.sttEngine = a.sttEngine;
    s.sttConnectionId = a.sttConnectionId;
  }
  if (a.ttsEngine) {
    // A different engine has its own voices: the settings' voice and model don't carry over.
    if (a.ttsEngine !== settings.ttsEngine) s.ttsModel = null;
    s.ttsEngine = a.ttsEngine;
    s.ttsConnectionId = a.ttsConnectionId;
    s.ttsVoice = a.ttsVoice;
  } else if (a.ttsVoice) s.ttsVoice = a.ttsVoice;
  if (a.wakeWord !== null) s.wakeWord = a.wakeWord;
  if (a.speechRate != null) s.ttsRate = a.speechRate;
  return s;
}

/** The persona a turn runs with. */
export const personaOf = (a: Pick<AssistantOverrides, "systemPrompt" | "temperature"> | null | undefined) => ({
  system: a?.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
  temperature: a?.temperature ?? undefined,
});

export const DEFAULT_ASSISTANT = { name: "Jarvis", systemPrompt: DEFAULT_SYSTEM_PROMPT } as const;

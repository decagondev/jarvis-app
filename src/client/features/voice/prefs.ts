import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";

/** What the voice controls need from the user's settings. */
export type VoicePrefs = {
  autoSend: boolean;
  prefer: "browser" | "server";
  language?: string;
  autoSpeak: Settings["ttsAutoSpeak"];
  voice: string | null;
  rate: number;
  pitch: number;
};

export function voicePrefs(settings: Settings | undefined): VoicePrefs {
  const s = settings ?? DEFAULT_SETTINGS;
  return {
    autoSend: s.voiceAutoSend,
    prefer: s.sttEngine === "browser" ? "browser" : "server",
    language: s.sttLanguage ?? undefined,
    autoSpeak: s.ttsAutoSpeak,
    voice: s.ttsVoice,
    rate: s.ttsRate,
    pitch: s.ttsPitch,
  };
}

export const DEFAULT_VOICE_PREFS = voicePrefs(undefined);

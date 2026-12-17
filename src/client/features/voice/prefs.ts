import type { SpeakLimit } from "../../../shared/speech/speak-limit";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";

/** What the voice controls need from the user's settings. */
export type VoicePrefs = {
  autoSend: boolean;
  prefer: "browser" | "server";
  language?: string;
  autoSpeak: Settings["ttsAutoSpeak"];
  /** Which text-to-speech engine speaks replies: the browser's voices or the server's. */
  ttsPrefer: "browser" | "server";
  voice: string | null;
  rate: number;
  pitch: number;
  /** Hands-free (S19). */
  silenceMs: number;
  vadEngine: Settings["vadEngine"];
  /** Barge-in (S20). */
  bargeIn: boolean;
  /** Wake word (S21). */
  wakeWord: boolean;
  wakeSensitivity: number;
  /** How much of a reply is spoken on its own (S42): the active assistant's choice. */
  speakLimit: SpeakLimit;
};

export function voicePrefs(settings: Settings | undefined, speakLimit: SpeakLimit = "all"): VoicePrefs {
  const s = settings ?? DEFAULT_SETTINGS;
  return {
    autoSend: s.voiceAutoSend,
    prefer: s.sttEngine === "browser" ? "browser" : "server",
    language: s.sttLanguage ?? undefined,
    autoSpeak: s.ttsAutoSpeak,
    ttsPrefer: s.ttsEngine === "browser" ? "browser" : "server",
    voice: s.ttsVoice,
    rate: s.ttsRate,
    pitch: s.ttsPitch,
    silenceMs: s.voiceSilenceMs,
    vadEngine: s.vadEngine,
    bargeIn: s.bargeIn,
    wakeWord: s.wakeWord,
    wakeSensitivity: s.wakeSensitivity,
    speakLimit,
  };
}

export const DEFAULT_VOICE_PREFS = voicePrefs(undefined);

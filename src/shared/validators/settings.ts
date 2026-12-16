import { z } from "zod";
import { STT_ENGINE_IDS } from "../speech/stt-engines";
import { TTS_ENGINE_IDS } from "../speech/tts-engines";

export const THEMES = ["system", "light", "dark"] as const;
/** When replies are spoken (S15): never, after a spoken message, or always. */
export const AUTO_SPEAK = ["never", "after-voice", "always"] as const;
/** Which speech detector hands-free mode uses (S19): Silero with a loudness fallback, or loudness only. */
export const VAD_ENGINES = ["auto", "energy"] as const;

export const settingsSchema = z.object({
  theme: z.enum(THEMES),
  /** The connection and model new conversations use (S08). Null until chosen. */
  defaultConnectionId: z.string().min(1).max(100).nullable(),
  defaultModelId: z.string().trim().min(1, "Enter a model id").max(200, "That model id is too long").nullable(),
  /** Send a spoken message as soon as its transcript is final, or leave it in the composer to edit (S13). */
  voiceAutoSend: z.boolean(),
  /** Speech-to-text engine (S14). Engines with a provider use `sttConnectionId`'s key. */
  sttEngine: z.enum(STT_ENGINE_IDS),
  sttConnectionId: z.string().min(1).max(100).nullable(),
  /** Null means the engine's default model. */
  sttModel: z.string().trim().min(1).max(100).nullable(),
  /** A BCP 47 tag such as `en-GB`; null means detect (server) or the browser's language. */
  sttLanguage: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Use a language tag such as en-GB")
    .max(35)
    .nullable(),
  ttsAutoSpeak: z.enum(AUTO_SPEAK),
  /** The engine's voice id; null means its default voice. */
  ttsVoice: z.string().min(1).max(300).nullable(),
  ttsRate: z.number().min(0.5).max(2),
  /** Text-to-speech engine (S16); engines with a provider use `ttsConnectionId`'s key. */
  ttsEngine: z.enum(TTS_ENGINE_IDS),
  ttsConnectionId: z.string().min(1).max(100).nullable(),
  ttsModel: z.string().trim().min(1).max(100).nullable(),
  ttsPitch: z.number().min(0).max(2),
  /** Hands-free (S19): how long a pause ends what you're saying, in milliseconds. */
  voiceSilenceMs: z.number().int().min(400).max(3000),
  vadEngine: z.enum(VAD_ENGINES),
  /** Barge-in (S20): speaking while Jarvis talks (hands-free) cuts it off. Off by default: needs headphones. */
  bargeIn: z.boolean(),
  /** Wake word (S21): hands-free waits for "Hey Jarvis", heard on this device, before each turn. */
  wakeWord: z.boolean(),
  wakeSensitivity: z.number().min(0.1).max(0.9),
  /** The assistant new conversations and voice use (S22); null means the first one. */
  assistantId: z.string().min(1).max(100).nullable(),
});

/** PUT body: any subset of the settings; fields left out keep their value. */
export const settingsUpdateSchema = settingsSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine((v) => !(v.defaultConnectionId === null && v.defaultModelId), {
    message: "A default model needs a default connection",
    path: ["defaultModelId"],
  });

export type Settings = z.infer<typeof settingsSchema>;
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;
export type Theme = Settings["theme"];
export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  defaultConnectionId: null,
  defaultModelId: null,
  voiceAutoSend: true,
  sttEngine: "browser",
  sttConnectionId: null,
  sttModel: null,
  sttLanguage: null,
  ttsAutoSpeak: "after-voice",
  ttsVoice: null,
  ttsRate: 1,
  ttsPitch: 1,
  ttsEngine: "browser",
  ttsConnectionId: null,
  ttsModel: null,
  voiceSilenceMs: 900,
  vadEngine: "auto",
  bargeIn: false,
  wakeWord: false,
  wakeSensitivity: 0.5,
  assistantId: null,
};

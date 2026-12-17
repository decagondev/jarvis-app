import { z } from "zod";
import { VOICE_STYLES, type VoiceStyle } from "../assistant/voice-style";
import { STT_ENGINE_IDS } from "../speech/stt-engines";
import { TTS_ENGINE_IDS } from "../speech/tts-engines";
import { TOOL_IDS, type ToolId } from "../tools/ids";

export const MAX_SYSTEM_PROMPT = 8000;
export const MAX_FALLBACKS = 2;

const id = z.string().min(1).max(100);
const name = z.string().trim().min(1, "Give the assistant a name").max(60, "Keep the name under 60 characters");
const systemPrompt = z
  .string()
  .trim()
  .min(1, "Describe how the assistant should behave")
  .max(MAX_SYSTEM_PROMPT, `Keep the instructions under ${MAX_SYSTEM_PROMPT} characters`);

/**
 * What an assistant can set (S22). Everything but the name and instructions is optional: null means "use my
 * settings" (the default model, speech engines, voice and wake word).
 */
export const assistantFields = {
  name,
  systemPrompt,
  temperature: z.number().min(0).max(2).nullable(),
  connectionId: id.nullable(),
  modelId: z.string().trim().min(1).max(200).nullable(),
  sttEngine: z.enum(STT_ENGINE_IDS).nullable(),
  sttConnectionId: id.nullable(),
  ttsEngine: z.enum(TTS_ENGINE_IDS).nullable(),
  ttsConnectionId: id.nullable(),
  ttsVoice: z.string().min(1).max(300).nullable(),
  wakeWord: z.boolean().nullable(),
  /** The tools it may use (S23); null means every built-in tool. */
  tools: z.array(z.enum(TOOL_IDS)).max(TOOL_IDS.length).nullable(),
  /** "shared" memories, or only its "own" (S24). */
  memoryScope: z.enum(["shared", "own"]),
  /** How spoken replies are written (S40). */
  voiceStyle: z.enum(VOICE_STYLES),
  /** Models to try, in order, when its own fails before the first word (S27). Server connections only. */
  fallbacks: z
    .array(z.object({ connectionId: id, model: z.string().trim().min(1).max(200) }))
    .max(MAX_FALLBACKS, `At most ${MAX_FALLBACKS} fallbacks`)
    .nullable(),
};

const modelNeedsConnection = (v: { connectionId?: string | null; modelId?: string | null }) =>
  !(v.modelId && v.connectionId === null);

export const assistantCreateSchema = z
  .object(assistantFields)
  .partial()
  .extend({ name, systemPrompt })
  .refine(modelNeedsConnection, { message: "A model needs a connection", path: ["modelId"] });

export const assistantUpdateSchema = z
  .object(assistantFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine(modelNeedsConnection, { message: "A model needs a connection", path: ["modelId"] });

export type AssistantInput = z.infer<typeof assistantCreateSchema>;
export type AssistantUpdate = z.infer<typeof assistantUpdateSchema>;

export type AssistantView = {
  id: string;
  name: string;
  systemPrompt: string;
  temperature: number | null;
  connectionId: string | null;
  modelId: string | null;
  sttEngine: (typeof STT_ENGINE_IDS)[number] | null;
  sttConnectionId: string | null;
  ttsEngine: (typeof TTS_ENGINE_IDS)[number] | null;
  ttsConnectionId: string | null;
  ttsVoice: string | null;
  wakeWord: boolean | null;
  tools: ToolId[] | null;
  memoryScope: "shared" | "own";
  voiceStyle: VoiceStyle;
  fallbacks: { connectionId: string; model: string }[] | null;
  createdAt: number;
  updatedAt: number;
};

/**
 * An assistant as a file (S22). Portable between accounts: connections are described by provider and name,
 * never by id, and no key or key hint is ever included.
 */
const connectionRef = z.object({ provider: z.string().min(1).max(40), label: z.string().min(1).max(100) }).nullable();

export const assistantFileSchema = z.object({
  format: z.literal("jarvis-assistant"),
  version: z.literal(1),
  name,
  systemPrompt,
  temperature: assistantFields.temperature.optional().default(null),
  model: z
    .object({ connection: connectionRef, modelId: z.string().trim().min(1).max(200) })
    .nullable()
    .optional()
    .default(null),
  speechToText: z
    .object({ engine: z.enum(STT_ENGINE_IDS), connection: connectionRef })
    .nullable()
    .optional()
    .default(null),
  voice: z
    .object({
      engine: z.enum(TTS_ENGINE_IDS).nullable(),
      connection: connectionRef,
      voice: z.string().min(1).max(300).nullable(),
    })
    .nullable()
    .optional()
    .default(null),
  wakeWord: assistantFields.wakeWord.optional().default(null),
  tools: assistantFields.tools.optional().default(null),
  memoryScope: assistantFields.memoryScope.optional().default("shared"),
  voiceStyle: assistantFields.voiceStyle.optional().default("conversational"),
});

export type AssistantFile = z.infer<typeof assistantFileSchema>;

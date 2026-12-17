// Replies written for the ear (S40). When a turn will be spoken, the system prompt gains guidance after the
// assistant's own instructions, so the model writes something that sounds natural read aloud. Typed turns are
// left exactly as they were.

export const VOICE_STYLES = ["conversational", "brief", "off"] as const;
export type VoiceStyle = (typeof VOICE_STYLES)[number];
export const DEFAULT_VOICE_STYLE: VoiceStyle = "conversational";

export const VOICE_STYLE_LABELS: Record<VoiceStyle, string> = {
  conversational: "Conversational",
  brief: "Brief",
  off: "Off",
};

const CORE =
  "This reply will be spoken aloud as well as shown on screen. Lead with the answer in the first sentence. Use short, conversational sentences that are easy to follow by ear. Don't read out code, tables and links symbol by symbol: describe what they do or show in a sentence, and say what you've put on screen (for example, \"I've put the script on screen\"). Avoid stray symbols, emoji and long lists in the spoken part.";

const GUIDANCE: Record<VoiceStyle, string> = {
  conversational: CORE,
  brief: `${CORE} Keep the spoken part to two or three sentences unless the user asks for more.`,
  off: "",
};

/** The guidance a spoken turn adds for this style; empty when the style is off. */
export const voiceGuidance = (style: VoiceStyle): string => GUIDANCE[style];

/** The system prompt for a turn: the persona, then the voice guidance when the turn will be spoken. */
export function withVoiceGuidance(system: string, style: VoiceStyle | null | undefined, spoken: boolean | undefined) {
  const guidance = spoken ? voiceGuidance(style ?? DEFAULT_VOICE_STYLE) : "";
  return guidance ? `${system}\n\n${guidance}` : system;
}

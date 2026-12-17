// Hands-free voice commands (S42), recognised from the transcript on the device before any model call. Only a
// whole short phrase counts, so a real request that starts with the same words ("how do I stop a process")
// still goes to the model.

export type VoiceCommand = "continue" | "read-code" | "stop" | "repeat";

const COMMANDS: [VoiceCommand, RegExp][] = [
  ["continue", /^(?:keep going|carry on|go on|continue|tell me more|more|go ahead)$/],
  ["read-code", /^(?:read|say) (?:me |out )?(?:the |that )?code(?: (?:out|aloud|out loud))?$/],
  ["stop", /^(?:stop|stop talking|stop speaking|be quiet|quiet|shush|that's enough|that is enough|enough)$/],
  [
    "repeat",
    /^(?:(?:can|could) you )?(?:say that again|repeat that|repeat|say again|pardon|come again|what did you say)$/,
  ],
];

/** The command a transcript is, or null when it's a message for the model. */
export function voiceCommand(transcript: string): VoiceCommand | null {
  const said = transcript
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:hey |ok |okay )?jarvis /, "")
    .replace(/^(?:please )/, "")
    .replace(/ (?:please|now|jarvis)$/, "")
    .trim();
  return COMMANDS.find(([, re]) => re.test(said))?.[0] ?? null;
}

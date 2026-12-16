// The whole voice turn as a pure reducer (S18): idle → listening → transcribing → thinking → speaking → idle,
// plus error. The VoiceSessionController feeds it from the microphone, the chat and the speaker; the orb and
// captions render it.

export type VoiceSessionState =
  | { phase: "idle" }
  | { phase: "listening" }
  | { phase: "transcribing" }
  /** A message is out; `replyDone` once the reply has finished but its speech hasn't started or ended. */
  | { phase: "thinking"; said: string; replyDone: boolean }
  | { phase: "speaking"; said: string; sentence: string }
  | { phase: "error"; message: string };

export type VoicePhase = VoiceSessionState["phase"];

export type VoiceSessionEvent =
  | { type: "listen" } // the microphone is opening (also interrupts thinking or speaking)
  | { type: "interrupt" } // barge-in (S20): the user talked over Jarvis, which stops and listens
  | { type: "release" } // let go: waiting for the last words
  | { type: "transcribed" } // the transcript went to the composer (sent or left to edit)
  | { type: "turn"; text: string } // a message was sent, spoken or typed
  | { type: "speech"; sentence: string } // a sentence started playing
  | { type: "quiet" } // speech ended
  | { type: "reply-end"; speaking: boolean } // the reply finished; `speaking` if it is (still) being read
  | { type: "cancel" }
  | { type: "fail"; message: string }
  | { type: "dismiss" };

export const SESSION_IDLE: VoiceSessionState = { phase: "idle" };

export function voiceSession(state: VoiceSessionState, event: VoiceSessionEvent): VoiceSessionState {
  switch (event.type) {
    case "listen":
      return state.phase === "listening" ? state : { phase: "listening" };
    case "interrupt":
      return state.phase === "thinking" || state.phase === "speaking" ? { phase: "listening" } : state;
    case "release":
      return state.phase === "listening" ? { phase: "transcribing" } : state;
    case "transcribed":
      return state.phase === "listening" || state.phase === "transcribing" ? SESSION_IDLE : state;
    case "turn":
      return { phase: "thinking", said: event.text, replyDone: false };
    case "speech":
      if (state.phase === "listening" || state.phase === "transcribing") return state; // the user has the floor
      return {
        phase: "speaking",
        said: state.phase === "thinking" || state.phase === "speaking" ? state.said : "",
        sentence: event.sentence,
      };
    case "quiet":
      if (state.phase === "speaking") return SESSION_IDLE;
      return state.phase === "thinking" && state.replyDone ? SESSION_IDLE : state;
    case "reply-end":
      if (state.phase !== "thinking") return state;
      return event.speaking ? { ...state, replyDone: true } : SESSION_IDLE;
    case "cancel":
      return state.phase === "idle" || state.phase === "error" ? state : SESSION_IDLE;
    case "fail":
      return { phase: "error", message: event.message };
    case "dismiss":
      return state.phase === "error" ? SESSION_IDLE : state;
  }
}

/** Short words for the orb's label. */
export const PHASE_LABELS: Record<VoicePhase, string> = {
  idle: "Ready",
  listening: "Listening",
  transcribing: "Transcribing",
  thinking: "Thinking",
  speaking: "Speaking",
  error: "Voice problem",
};

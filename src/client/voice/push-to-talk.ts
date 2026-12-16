// Push-to-talk as a pure reducer: every transition is unit-tested without audio. usePushToTalk drives the
// recorder and the speech-to-text engine from these states.
import type { VoiceErrorCode } from "./ports";

export type PushToTalkState =
  | { status: "idle"; hint?: "hold" }
  | { status: "starting"; released: boolean } // waiting for the microphone
  | { status: "listening"; final: string; interim: string }
  | { status: "finishing"; final: string; interim: string } // released; waiting for the last words
  | { status: "done"; text: string } // a transcript to deliver; the hook then resets
  | { status: "error"; code: VoiceErrorCode; message?: string };

export type PushToTalkEvent =
  | { type: "press" }
  | { type: "mic-ready" }
  | { type: "interim"; text: string }
  | { type: "final"; text: string }
  | { type: "release" }
  | { type: "cancel" }
  | { type: "end" }
  | { type: "error"; code: VoiceErrorCode; message?: string }
  | { type: "reset" };

export const IDLE: PushToTalkState = { status: "idle" };

const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(" ");

export function pushToTalk(state: PushToTalkState, event: PushToTalkEvent): PushToTalkState {
  switch (event.type) {
    case "press":
      return state.status === "idle" || state.status === "error" ? { status: "starting", released: false } : state;
    case "mic-ready":
      if (state.status !== "starting") return state;
      // Released before the microphone opened: a tap, not a hold. Nothing was said.
      return state.released ? { status: "idle", hint: "hold" } : { status: "listening", final: "", interim: "" };
    case "interim":
      return state.status === "listening" || state.status === "finishing" ? { ...state, interim: event.text } : state;
    case "final":
      return state.status === "listening" || state.status === "finishing"
        ? { ...state, final: join(state.final, event.text), interim: "" }
        : state;
    case "release":
      if (state.status === "starting") return { ...state, released: true };
      return state.status === "listening" ? { ...state, status: "finishing" } : state;
    case "cancel":
      return state.status === "starting" || state.status === "listening" || state.status === "finishing" ? IDLE : state;
    case "end": {
      if (state.status !== "listening" && state.status !== "finishing") return state;
      // A recogniser that ends without a final result still heard the interim words.
      const text = join(state.final, state.interim);
      return text ? { status: "done", text } : { status: "error", code: "no-speech" };
    }
    case "error":
      // Aborting on purpose reports nothing; any other failure is shown until the next press or reset.
      return state.status === "idle" || state.status === "done"
        ? state
        : { status: "error", code: event.code, ...(event.message ? { message: event.message } : {}) };
    case "reset":
      return IDLE;
  }
}

/** True while the microphone is (or is about to be) open. */
export const isActive = (s: PushToTalkState) =>
  s.status === "starting" || s.status === "listening" || s.status === "finishing";

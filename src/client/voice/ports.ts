// Client-only voice ports (docs/ARCHITECTURE.md §3). Engines in ./engines implement them; features receive
// them through VoiceEnginesProvider, so tests inject fakes and no feature imports an engine.

export type VoiceErrorCode =
  | "not-allowed" // the user or the browser refused the microphone
  | "no-microphone" // no input device, or it is in use elsewhere
  | "no-speech" // nothing was heard
  | "network" // the recogniser needs a network it could not reach
  | "unsupported" // this browser cannot do it
  | "failed"; // anything else

export class VoiceError extends Error {
  constructor(
    readonly code: VoiceErrorCode,
    message: string = VOICE_ERROR_MESSAGES[code],
  ) {
    super(message);
    this.name = "VoiceError";
  }
}

/** What the user is told for each failure: what happened and what to do about it. */
export const VOICE_ERROR_MESSAGES: Record<VoiceErrorCode, string> = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings, then try again.",
  "no-microphone": "No microphone was found, or another app is using it.",
  "no-speech": "I didn't hear anything. Hold the button while you speak.",
  network: "Speech recognition needs a network connection and couldn't reach it.",
  unsupported: "This browser can't record or recognise speech.",
  failed: "Voice input stopped unexpectedly. Try again.",
};

/** Microphone capture: asks for permission, reports a 0–1 input level while recording, returns the audio. */
export interface AudioRecorder {
  isSupported(): boolean;
  /** Starts capturing. Rejects with a VoiceError (not-allowed, no-microphone, unsupported). */
  start(opts?: { onLevel?: (level: number) => void }): Promise<void>;
  /** Stops capturing and releases the microphone. Resolves with the audio, or null if nothing was recorded. */
  stop(): Promise<Blob | null>;
}

export interface SpeechToTextHandlers {
  /** The best guess so far for the words not yet final; replaces the previous interim text. */
  onInterim(text: string): void;
  /** A finished piece of the transcript; pieces arrive in order. */
  onFinal(text: string): void;
  onError(error: VoiceError): void;
  /** The session is over: after stop(), abort() or an error. Called exactly once. */
  onEnd(): void;
}

export interface SpeechToTextSession {
  /** Stop listening and deliver what was heard, then end. */
  stop(): void;
  /** Stop listening and discard what was heard, then end. */
  abort(): void;
}

/** Speech-to-text as the voice controls see it, whether it runs in the browser or on a server. */
export interface SpeechToTextEngine {
  readonly id: string;
  /** Reads inside a sentence: "Using {label}." */
  readonly label: string;
  isSupported(): boolean;
  start(opts: { language?: string }, handlers: SpeechToTextHandlers): SpeechToTextSession;
}

export interface VoiceEngines {
  recorder: AudioRecorder;
  /** Speech-to-text engines in order of preference; the first supported one is used. */
  speechToText: SpeechToTextEngine[];
}

export type SpeechToTextChoice = { engine: SpeechToTextEngine; reason?: undefined } | { engine: null; reason: string };

/** The preferred engine if this browser supports it, else the first it supports, else why voice is unavailable. */
export function pickSpeechToText(engines: VoiceEngines, prefer?: string): SpeechToTextChoice {
  if (!engines.recorder.isSupported()) {
    return {
      engine: null,
      reason: "This browser can't use a microphone here. Voice input needs a secure (https) page.",
    };
  }
  const supported = engines.speechToText.filter((e) => e.isSupported());
  const engine = supported.find((e) => e.id === prefer) ?? supported[0];
  return engine
    ? { engine }
    : { engine: null, reason: "This browser has no built-in speech recognition. Try Chrome, Edge or Safari." };
}

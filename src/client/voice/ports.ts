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
  /**
   * Starts capturing. Rejects with a VoiceError (not-allowed, no-microphone, unsupported). With `record: false`
   * the microphone opens (for a detector) but nothing is recorded until `restart()`.
   */
  start(opts?: { onLevel?: (level: number) => void; record?: boolean }): Promise<void>;
  /** Stops capturing and releases the microphone. Resolves with the audio, or null if nothing was recorded. */
  stop(): Promise<Blob | null>;
  /** The live microphone stream while capturing, for a voice activity detector to listen to (S19). */
  stream?(): MediaStream | null;
  /** Drops what has been recorded and starts a fresh recording on the open microphone (S20 barge-in). */
  restart?(): void;
}

/** Hears "Hey Jarvis" on this device (S21). Nothing leaves the device while it listens. */
export interface WakeWordDetector {
  readonly id: string;
  readonly label: string;
  isSupported(): boolean;
  /** Starts listening to the microphone stream; `sensitivity` is 0.1–0.9. Rejects if it can't start. */
  start(
    input: { stream: MediaStream | null; sensitivity: number },
    handlers: { onWake(): void; onError?(error: VoiceError): void },
  ): Promise<WakeWordSession>;
}

export interface WakeWordSession {
  stop(): void;
}

export interface VoiceActivityHandlers {
  /** Speech began. */
  onSpeechStart(): void;
  /** Speech ended: `silenceMs` of quiet followed it. */
  onSpeechEnd(): void;
  /** The detector failed (it couldn't load, for example); the caller may fall back to another. */
  onError?(error: VoiceError): void;
}

/** Hears when someone starts and stops speaking, so hands-free mode knows when a turn ends (S19). */
export interface VoiceActivityDetector {
  readonly id: string;
  readonly label: string;
  isSupported(): boolean;
  /**
   * Starts listening. `level` is fed the microphone level (0–1) as it arrives, for detectors that work on
   * loudness; `stream` is the microphone for detectors that analyse the audio itself. Rejects if it can't start.
   */
  start(
    input: { stream: MediaStream | null; silenceMs: number },
    handlers: VoiceActivityHandlers,
  ): Promise<VoiceActivitySession>;
}

export interface VoiceActivitySession {
  /** The microphone level, for loudness-based detectors. */
  level(level: number, now: number): void;
  stop(): void;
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

/** A voice a text-to-speech engine offers. */
export interface VoiceOption {
  id: string;
  name: string;
  /** BCP 47 tag, e.g. en-GB. */
  lang: string;
  /** True when the voice runs on this device rather than a network service. */
  local: boolean;
}

export interface SpeakOptions {
  /** A VoiceOption id; null or unknown means the engine's default voice. */
  voice?: string | null;
  /** 0.5–2, 1 is normal. */
  rate?: number;
  /** 0–2, 1 is normal. */
  pitch?: number;
  /** BCP 47 tag used when no voice is chosen. */
  lang?: string;
}

/** Speech made ready ahead of its turn (fetched and decoded), played when the one before it ends. */
export interface SpeechClip {
  /** Plays the clip; resolves when it has (nearly) finished, or as soon as `signal` aborts (which stops it). */
  play(signal: AbortSignal): Promise<void>;
}

/** Text-to-speech as the client uses it, whether it speaks in the browser or plays audio from a server. */
export interface TextToSpeechEngine {
  readonly id: string;
  readonly label: string;
  isSupported(): boolean;
  voices(): Promise<VoiceOption[]>;
  /**
   * Speaks already-speakable text (see toSpeakable). Resolves when it has finished, or as soon as
   * `signal` aborts (which stops it). Rejects with a VoiceError if speaking fails.
   */
  speak(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<void>;
  /**
   * Gets one sentence ready without playing it, so it can start the moment the previous one ends. Engines
   * without it are queued through `speak`.
   */
  prepare?(text: string, opts: SpeakOptions, signal: AbortSignal): Promise<SpeechClip>;
  /** Called from a click or key press, so later playback isn't blocked by the browser's autoplay rules. */
  unlock?(): void;
  /** How loud the speech playing now is, 0–1, for the orb (S18). Engines that can't measure it omit this. */
  outputLevel?(): number;
}

export interface VoiceEngines {
  recorder: AudioRecorder;
  /** Speech-to-text engines in order of preference; the first supported one is used. */
  speechToText: SpeechToTextEngine[];
  /** Text-to-speech engines in order of preference; the first supported one is used. */
  textToSpeech: TextToSpeechEngine[];
  /** Voice activity detectors for hands-free mode, best first; later ones are fallbacks (S19). */
  voiceActivity?: VoiceActivityDetector[];
  /** The on-device wake word detector (S21). */
  wakeWord?: WakeWordDetector;
}

/** The preferred text-to-speech engine if supported here, else the first that is, else none. */
export function pickTextToSpeech(engines: Pick<VoiceEngines, "textToSpeech">, prefer?: string) {
  const supported = engines.textToSpeech.filter((e) => e.isSupported());
  return supported.find((e) => e.id === prefer) ?? supported[0] ?? null;
}

export type SpeechToTextChoice = { engine: SpeechToTextEngine; reason?: undefined } | { engine: null; reason: string };

/** The preferred engine if this browser supports it, else the first it supports, else why voice is unavailable. */
export function pickSpeechToText(
  engines: Pick<VoiceEngines, "recorder" | "speechToText">,
  prefer?: string,
): SpeechToTextChoice {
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

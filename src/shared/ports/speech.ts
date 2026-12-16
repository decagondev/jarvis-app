// Speech ports (docs/ARCHITECTURE.md §3). Server adapters implement SpeechToText; the client's voice
// controls use their own session-shaped port (src/client/voice/ports.ts).
import type { ProviderError } from "../errors";

export interface Transcript {
  text: string;
  /** ISO 639-1 code when the engine reports it. */
  language?: string;
  durationSec?: number;
}

export interface TranscribeOptions {
  mimeType: string;
  /** ISO 639-1 code; omitted means detect. */
  language?: string;
}

export interface SpeechToText {
  /** Rejects with a {@link SpeechError}; never with a raw response body or a key. */
  transcribe(audio: ArrayBuffer, opts: TranscribeOptions, signal: AbortSignal): Promise<Transcript>;
}

/** A transcription failure that is safe to show. */
export class SpeechError extends Error {
  constructor(readonly error: ProviderError) {
    super(error.message);
    this.name = "SpeechError";
  }
}

/** A voice a server text-to-speech engine offers. */
export interface VoiceInfo {
  id: string;
  name: string;
  /** BCP 47 tag or a description such as "British", when known. */
  accent?: string;
}

export interface SynthesizeOptions {
  model: string;
  voice: string;
  /** 1 is normal; each adapter clamps to what its provider allows. */
  speed?: number;
}

export interface SpeechAudio {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
}

export interface TextToSpeech {
  /** Rejects with a {@link SpeechError}; never with a raw response body or a key. */
  synthesize(text: string, opts: SynthesizeOptions, signal: AbortSignal): Promise<SpeechAudio>;
}

/** Engines whose voices are fetched from the provider (others have a fixed list). */
export interface VoiceCatalog {
  voices(signal: AbortSignal): Promise<VoiceInfo[]>;
}

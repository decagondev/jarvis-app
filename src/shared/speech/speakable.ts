// Turning a Markdown reply into words worth saying out loud. Pure functions, used by every TTS engine.
import { SentenceChunker } from "./sentence-chunker";

/**
 * Markdown → plain speakable text (S41): notes for code, tables, diagrams and formulas, links read by their text,
 * and text normalised for speech. It runs the streaming chunker over the whole reply, so a reply read again says
 * exactly what it said while it streamed.
 */
export function toSpeakable(markdown: string): string {
  const chunker = new SentenceChunker();
  return [...chunker.push(markdown), ...chunker.flush()].join(" ");
}

export { splitForSpeech } from "./split";

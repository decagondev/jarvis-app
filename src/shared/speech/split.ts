// Splitting speakable text into pieces a speech engine handles well. Kept apart from `toSpeakable`, so the
// engines that only split text don't load the chunker, notes and normaliser with the page (S41).

/**
 * Splits speakable text into pieces of at most `max` characters, at sentence ends where possible, then at
 * commas, then at spaces. Browsers cut off long utterances, and server engines start sooner on short ones.
 */
export function splitForSpeech(text: string, max = 200): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)?.map((s) => s.trim()) ?? [clean];
  const pieces: string[] = [];
  const push = (part: string) => {
    if (part.length <= max) return pieces.push(part);
    const byComma = part.split(/(?<=,)\s+/);
    if (byComma.length > 1) return pack(byComma);
    let line = "";
    for (const word of part.split(" ")) {
      if (line && `${line} ${word}`.length > max) {
        pieces.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) pieces.push(line);
  };
  const pack = (parts: string[]) => {
    let current = "";
    for (const part of parts) {
      if (current && `${current} ${part}`.length > max) {
        push(current);
        current = part;
      } else current = current ? `${current} ${part}` : part;
    }
    if (current) push(current);
  };
  pack(sentences);
  return pieces;
}

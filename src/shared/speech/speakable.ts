// Turning a Markdown reply into words worth saying out loud. Pure functions, used by every TTS engine.

const CODE_NOTE = "The code is on screen.";

/** Adds a full stop to a phrase that doesn't already end with punctuation. */
const sentence = (s: string) => (/[.!?:;,]$/.test(s) ? s : `${s}.`);

/** Markdown → plain speakable text: no symbols, code replaced by a short note, links read by their text. */
export function toSpeakable(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, "\n");
  // Fenced code blocks become one spoken note (a paragraph of its own).
  text = text.replace(/(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)/g, `$1\n${CODE_NOTE}\n`);
  // Maths (S39) is left out of speech for now: display maths entirely, inline maths from its sentence.
  text = text
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, "")
    .replace(/\\\([\s\S]*?\\\)/g, "")
    .replace(/\$(?![\s$])(?:\\\$|[^$\n])+?(?<![\s\\])\$(?!\d)/g, "");
  // GitHub-style alerts: the marker is read as its label.
  text = text.replace(
    /^(>\s*)\[!(note|tip|important|warning|caution)\][ \t]*/gim,
    (_m, quote: string, kind: string) => `${quote}${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()}. `,
  );
  text = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images: their description
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links: their text
    .replace(/<https?:\/\/[^>]+>/g, "a link")
    .replace(/https?:\/\/[^\s)]+?(?=[.,;:!?]?(\s|$))/g, "a link")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])([*_])(?!\s)(.+?)(?<!\s)\2(?!\w)/g, "$1$3")
    .replace(/~~(.+?)~~/g, "$1");

  const phrases: string[] = [];
  for (const raw of text.split("\n")) {
    let line = raw.trim();
    if (!line) {
      phrases.push("");
      continue;
    }
    if (/^([-*_]\s*){3,}$/.test(line)) continue; // horizontal rule
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line)) continue; // table separator
    line = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/^([-*+]|\d+[.)])\s+/, "");
    if (line.includes("|")) {
      line = line
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(", ");
    }
    // A list item, heading or table row is its own phrase; prose lines continue the paragraph.
    const standalone = /^(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\|)/.test(raw.trim());
    phrases.push(standalone ? sentence(line) : line);
  }

  // Paragraphs end with a full stop so the voice pauses between them.
  const paragraphs = phrases
    .join("\n")
    .split(/\n{2,}/)
    .map((p) =>
      p
        .replace(/\s+/g, " ")
        .replace(/\s+([.,;:!?])/g, "$1")
        .trim(),
    )
    .filter(Boolean);
  return paragraphs.length <= 1 ? (paragraphs[0] ?? "") : paragraphs.map(sentence).join(" ");
}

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

// One stretch of a reply's prose (no code, table or display-maths blocks; the chunker notes those) turned into
// what is said and what is on screen (S41). The on-screen form lets the page highlight the sentence being spoken
// even though normalisation changed its words.
import { normaliseForSpeech, readInlineCode, readMaths } from "./normalise";

/** Private-use characters mark inline code and maths while Markdown is stripped, so each can be read its own way afterwards. */
const CODE_OPEN = "\uE000";
const CODE_CLOSE = "\uE001";
const MATH_OPEN = "\uE002";
const MATH_CLOSE = "\uE003";
const MARKED = /\uE000([^\uE001]*)\uE001|\uE002([^\uE003]*)\uE003/g;

/** Adds a full stop to a phrase that doesn't already end with punctuation. */
export const sentence = (s: string) => (!s || /[.!?:;,]$/.test(s) ? s : `${s}.`);

export interface SpokenProse {
  /** What is said. */
  text: string;
  /** The same words as they appear on screen, for the spoken-sentence highlight. */
  shown: string;
}

function strip(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, "\n");
  // Display maths inside a paragraph is dropped (a block of it gets a note); inline maths is read.
  text = text
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, "")
    .replace(/\\\(([\s\S]*?)\\\)/g, `${MATH_OPEN}$1${MATH_CLOSE}`)
    .replace(/\$(?![\s$])((?:\\\$|[^$\n])+?)(?<![\s\\])\$(?!\d)/g, `${MATH_OPEN}$1${MATH_CLOSE}`);
  // GitHub-style alerts: the marker is read as its label.
  text = text.replace(
    /^(>\s*)\[!(note|tip|important|warning|caution)\][ \t]*/gim,
    (_m, quote: string, kind: string) => `${quote}${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()}. `,
  );
  text = text
    .replace(/^\[\^[^\]\s]+\]:.*$/gm, "") // footnote definitions: shown at the end, not read
    .replace(/\[\^[^\]\s]+\]/g, "") // footnote references
    .replace(/`([^`]+)`/g, `${CODE_OPEN}$1${CODE_CLOSE}`)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images: their description
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links: their text
    .replace(/<https?:\/\/[^>]+>/g, "a link")
    .replace(/https?:\/\/[^\s)]+?(?=[.,;:!?]?(\s|$))/g, "a link")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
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
      .replace(/^([-*+]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "");
    if (line.includes("|")) {
      line = line
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(", ");
    }
    // A list item, heading, quote or table row is its own phrase; prose lines continue the paragraph.
    const standalone = /^(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\|)/.test(raw.trim());
    phrases.push(standalone ? sentence(line) : line);
  }
  const paragraphs = phrases
    .join("\n")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return paragraphs.length <= 1 ? (paragraphs[0] ?? "") : paragraphs.map(sentence).join(" ");
}

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/([([])\s+/g, "$1")
    .replace(/\s+([.,;:!?)\]])/g, "$1")
    .trim();

/** A stretch of prose Markdown → what is said and what is shown. Both empty when nothing is worth saying. */
export function speakProse(markdown: string): SpokenProse {
  const stripped = strip(markdown);
  const shown = tidy(stripped.replace(MARKED, (_m, code?: string) => code ?? ""));
  let text = "";
  let last = 0;
  for (const m of stripped.matchAll(MARKED)) {
    text += normaliseForSpeech(stripped.slice(last, m.index));
    text += ` ${m[1] !== undefined ? readInlineCode(m[1]) : readMaths(m[2] ?? "")} `;
    last = (m.index ?? 0) + m[0].length;
  }
  text += normaliseForSpeech(stripped.slice(last));
  text = tidy(text);
  return /[\p{L}\p{N}]/u.test(text) ? { text, shown } : { text: "", shown: "" };
}

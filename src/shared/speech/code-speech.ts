// "Read the code" (S42): a code block read aloud a line at a time, saying the symbols that change its meaning,
// so it can be followed by ear. Long blocks stop after a while and point to the screen.
import { languageOf } from "../markdown/code-languages";

const MAX_LINES = 30;

/** Symbols as words, longest first so "==" is read before "=". */
const SYMBOLS: [string, string][] = [
  ["===", " equals equals equals "],
  ["!==", " not equals equals "],
  ["==", " equals equals "],
  ["!=", " not equals "],
  ["=>", ", arrow, "],
  ["->", ", arrow, "],
  ["<=", " less than or equal to "],
  [">=", " greater than or equal to "],
  ["&&", " and "],
  ["||", " or "],
  ["::", " colon colon "],
  ["(", ", open bracket, "],
  [")", ", close bracket, "],
  ["[", ", open square bracket, "],
  ["]", ", close square bracket, "],
  ["{", ", open brace, "],
  ["}", ", close brace, "],
  ["=", " equals "],
  ["+", " plus "],
  ["-", " minus "],
  ["*", " times "],
  ["/", " slash "],
  ["<", " less than "],
  [">", " greater than "],
  [":", ", colon, "],
  [".", " dot "],
  [",", " comma "],
  ["_", " underscore "],
  ["#", " hash "],
  ["!", " not "],
  ["%", " percent "],
  ['"', " quote "],
  ["'", " quote "],
  ["`", " backtick "],
];
const PATTERN = new RegExp(SYMBOLS.map(([s]) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
const WORDS = new Map(SYMBOLS);

function speakLine(line: string): string {
  const said = line
    .trim()
    .replace(/;$/, "")
    .replace(PATTERN, (s) => WORDS.get(s) ?? s)
    .replace(/\s+/g, " ")
    .replace(/(,\s*)+/g, ", ")
    .replace(/\s+,/g, ",")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
  return said ? `${said}.` : "";
}

/** A code block as sentences to speak: an introduction, each non-blank line, and a pointer for the rest. */
export function codeForSpeech(code: string, lang: string): string[] {
  const known = languageOf(lang);
  const name = known && known.id !== "text" ? `the ${known.label}` : "the code";
  const lines = code.split("\n").map(speakLine).filter(Boolean);
  const out = [`Here's ${name}, line by line.`, ...lines.slice(0, MAX_LINES)];
  const rest = lines.length - MAX_LINES;
  if (rest > 0) out.push(`The other ${rest} line${rest === 1 ? " is" : "s are"} on screen.`);
  return out;
}

/** The last code block of a reply (not a diagram), or null. */
export function lastCodeBlock(markdown: string): { lang: string; code: string } | null {
  const blocks = [
    ...markdown.replace(/\r\n?/g, "\n").matchAll(/(^|\n)[ \t]{0,3}(```|~~~)([^\n]*)\n([\s\S]*?)\n[ \t]{0,3}\2/g),
  ]
    .map((m) => ({ lang: m[3].trim().split(/\s/)[0] ?? "", code: m[4] }))
    .filter((b) => b.lang.toLowerCase() !== "mermaid");
  return blocks.at(-1) ?? null;
}

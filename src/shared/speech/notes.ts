// Spoken notes for what a reply shows rather than says (S41): code by its language, diagrams by their kind,
// tables from their header row, and formulas. Neighbouring blocks share one note, and a note never repeats the
// phrase said just before it.
import { languageOf } from "../markdown/code-languages";
import { diagramKind } from "../markdown/diagram-kind";

export type NoteBlock =
  | { kind: "code"; lang: string }
  | { kind: "diagram"; label: string }
  | { kind: "table"; rows: number; columns: string[] }
  | { kind: "maths" };

const NUMBERS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
export const spell = (n: number) => NUMBERS[n] ?? String(n);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const article = (s: string) => (/^[aeiou]/i.test(s) ? `an ${s}` : `a ${s}`);
const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const SHELLS = new Set(["bash", "powershell"]);

/** A fenced code block, from its info string. Mermaid blocks are diagrams. */
export const codeBlock = (info: string): NoteBlock => ({ kind: "code", lang: info.trim().split(/\s/)[0] ?? "" });
export const diagramBlock = (source: string): NoteBlock => ({ kind: "diagram", label: diagramKind(source) });

/** A Markdown table: its body row count and its header cells, without formatting or units in brackets. */
export function tableBlock(markdown: string): NoteBlock {
  const rows = markdown
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const cells = (row: string) =>
    row
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) =>
        c
          .replace(/[*_`]/g, "")
          .replace(/\s*\([^)]*\)/g, "")
          .trim(),
      );
  return { kind: "table", rows: Math.max(0, rows.length - 2), columns: rows[0] ? cells(rows[0]) : [] };
}

/** How to say a code block's language: "the Python", "the command", or "the code". */
function codeNoun(lang: string, many: boolean): string {
  const known = languageOf(lang);
  if (!known || known.id === "text") return many ? "snippets" : "the code";
  if (SHELLS.has(known.id)) return many ? "commands" : "the command";
  return many ? `${known.label} snippets` : `the ${known.label}`;
}

/** A header said mid-sentence: title-case words in lower case ("Day Length" → "day length"); acronyms kept. */
const column = (c: string) => (c.split(" ").length < 4 ? c.replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase()) : c);

function tablePhrase(b: Extract<NoteBlock, { kind: "table" }>): string {
  // The first column usually names the rows; the others are what's compared. A blank first header is the same.
  const compared = b.columns.slice(1).filter(Boolean);
  const named = compared.every((c) => /^[A-Z]/.test(c)) && compared.length > 0 && b.columns[0] === "";
  const shown = named ? compared : compared.map(column);
  const rows = `${spell(b.rows)} row${b.rows === 1 ? "" : "s"}`;
  if (!shown.length) return `a table on screen with ${rows}`;
  const what =
    shown.length > 3 ? `${shown.slice(0, 2).join(", ")} and ${spell(shown.length - 2)} more columns` : list(shown);
  return `a table on screen with ${rows} comparing ${what}`;
}

type Phrase = (what: string) => string;
const CODE: Phrase[] = [
  (w) => `I've put ${w} on screen.`,
  (w) => `${cap(w)}'s on screen.`,
  (w) => `You'll find ${w} on screen.`,
];
const CODE_MANY: Phrase[] = [
  (w) => `I've put ${w} on screen.`,
  (w) => `${cap(w)} are on screen.`,
  (w) => `You'll find ${w} on screen.`,
];
const THERE: Phrase[] = [(w) => `There's ${w}.`, (w) => `I've put ${w}.`];
const DRAWN: Phrase[] = [(w) => `There's ${w} on screen.`, (w) => `I've drawn ${w} on screen.`];
const FORMULA: Phrase[] = [() => "There's a formula on screen.", () => "I've put the formula on screen."];
const FORMULAS: Phrase[] = [(n) => `I've put ${n} formulas on screen.`, (n) => `There are ${n} formulas on screen.`];

/** Says notes for blocks, turning through phrasings so no two notes in a row sound the same. */
export class Notes {
  private turn = 0;

  /** The next phrasing in turn: notes of the same kind in a row always use different phrasings. */
  private pick(phrases: Phrase[], what: string): string {
    return phrases[this.turn++ % phrases.length](what);
  }

  /** The notes for neighbouring blocks: one for each run of code or of formulas, one for each other block. */
  say(blocks: NoteBlock[]): string[] {
    const runs: NoteBlock[][] = [];
    for (const b of blocks) {
      const run = runs.at(-1);
      if (run && run[0].kind === b.kind && (b.kind === "code" || b.kind === "maths")) run.push(b);
      else runs.push([b]);
    }
    return runs.map((run) => {
      const b = run[0];
      if (run.length > 1 && b.kind === "code") {
        const langs = new Set(run.map((r) => (r.kind === "code" ? (languageOf(r.lang)?.id ?? r.lang) : "")));
        const noun = langs.size === 1 ? codeNoun(b.lang, true) : "snippets";
        return this.pick(CODE_MANY, `${spell(run.length)} ${noun}`);
      }
      if (run.length > 1) return this.pick(FORMULAS, spell(run.length));
      if (b.kind === "code") return this.pick(CODE, codeNoun(b.lang, false));
      if (b.kind === "diagram") return this.pick(DRAWN, article(b.label.toLowerCase()));
      if (b.kind === "table") return this.pick(THERE, tablePhrase(b));
      return this.pick(FORMULA, "");
    });
  }
}

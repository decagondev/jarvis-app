// Text normalisation for speech (S41): the things a voice stumbles over in written text (versions, units,
// percentages, ranges, abbreviations, arrows, file paths, long identifiers and emoji) rewritten the way a person
// would say them. Pure, so the streaming chunker and replayed speech say the same thing.

type Rule = [RegExp, string | ((...m: string[]) => string)];

const dotted = (v: string) => v.split(".").join(" point ");

/** Units after a number: [pattern, singular, plural]. Case matters where a lower-case form means something else. */
const UNITS: [string, string, string][] = [
  ["(?:KB|kB|kb)", "kilobyte", "kilobytes"],
  ["(?:MB|mb)", "megabyte", "megabytes"],
  ["(?:GB|gb)", "gigabyte", "gigabytes"],
  ["(?:TB|tb)", "terabyte", "terabytes"],
  ["ms", "millisecond", "milliseconds"],
  ["(?:µs|us)", "microsecond", "microseconds"],
  ["ns", "nanosecond", "nanoseconds"],
  ["secs?", "second", "seconds"],
  ["mins?", "minute", "minutes"],
  ["hrs?", "hour", "hours"],
  ["GHz", "gigahertz", "gigahertz"],
  ["MHz", "megahertz", "megahertz"],
  ["kHz", "kilohertz", "kilohertz"],
  ["Hz", "hertz", "hertz"],
  ["km/h", "kilometre per hour", "kilometres per hour"],
  ["km", "kilometre", "kilometres"],
  ["cm", "centimetre", "centimetres"],
  ["mm", "millimetre", "millimetres"],
  ["kg", "kilogram", "kilograms"],
  ["mph", "mile per hour", "miles per hour"],
  ["fps", "frame per second", "frames per second"],
  ["px", "pixel", "pixels"],
  ["°C", "degree Celsius", "degrees Celsius"],
  ["°F", "degree Fahrenheit", "degrees Fahrenheit"],
  ["°", "degree", "degrees"],
];

const FILE_EXT =
  "ts|tsx|js|jsx|mjs|cjs|json|md|py|rs|go|java|rb|php|css|scss|html|yml|yaml|toml|sql|sh|ps1|txt|csv|xml|lock|env";

const words = (id: string) =>
  id
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();

const RULES: Rule[] = [
  // Emoji, with their skin tones, joiners and variation selectors.
  [/\p{Extended_Pictographic}(?:[\u{1F3FB}-\u{1F3FF}️]|‍\p{Extended_Pictographic})*️?/gu, ""],
  [/[️‍]/g, ""],
  // File paths read as their file name; file names as "name dot ext"; "Node.js" as "Node JS".
  [new RegExp(`(?<![\\w/])(?:[\\w.-]+/)+([\\w-]+\\.(?:${FILE_EXT}))\\b`, "g"), "$1"],
  [/(?<![\w\\])[A-Za-z]:\\(?:[\w.-]+\\)*([\w.-]+)/g, "$1"],
  [/\b([A-Z][A-Za-z]*)\.js\b/g, "$1 JS"],
  [new RegExp(`\\b([\\w-]+)\\.(${FILE_EXT})\\b`, "g"), "$1 dot $2"],
  // Versions: "v2.1" → "version 2.1", "24.14.0" → "24 point 14 point 0".
  [/\bv(\d+(?:\.\d+)*)\b/gi, (_m, v) => `version ${v.split(".").length > 2 ? dotted(v) : v}`],
  [/(?<![\d.])(\d+\.\d+\.\d+(?:\.\d+)?)(?![\d.]*\d)/g, (_m, v) => dotted(v)],
  // Percentages, then ranges between two numbers (not dates, not "GPT-4").
  [/(\d)\s?%/g, "$1 percent"],
  [/(?<![\w.-])([$£€]?)(\d+(?:[.,]\d+)?)\s?[-–—]\s?([$£€]?)(?!0\d)(\d+(?:[.,]\d+)?)(?![\w.-]*\d|-)/g, "$1$2 to $3$4"],
  // Dimensions and arithmetic between numbers.
  [/(?<![\w.])(?!0[xX])(\d+)\s?[x×]\s?(\d+)\b/g, "$1 by $2"],
  [/(\d) \+ (?=\d)/g, "$1 plus "],
  [/(\d) = (?=\d)/g, "$1 equals "],
  // Units after a number.
  ...UNITS.map(
    ([unit, one, many]): Rule => [
      new RegExp(`(\\d+(?:\\.\\d+)?)\\s?${unit}(?![\\w/])`, "g"),
      (_m, n) => `${n} ${n === "1" ? one : many}`,
    ],
  ),
  // Abbreviations.
  [/\be\.g\.,?/gi, "for example"],
  [/\bi\.e\.,?/gi, "that is"],
  [/\betc\.(?=\s+\p{Lu}|\s*$)/gu, "and so on."],
  [/\betc\./g, "and so on"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bapprox\.(?=\s)/gi, "approximately"],
  [/(?<!\w)w\/o(?!\w)/gi, "without"],
  [/(?<!\w)w\/(?=\s)/gi, "with"],
  [/\ba\.?k\.?a\.?(?=\s)/gi, "also known as"],
  [/#(?=\d)/g, "number "],
  [/\bNo\.\s?(?=\d)/g, "number "],
  // Arrows and symbols.
  [/\s*(?:<->|↔)\s*/g, " and "],
  [/\s*(?:->|→|=>|⇒)\s*/g, " to "],
  [/\s*(?:<-|←)\s*/g, " from "],
  [/\s+&\s+/g, " and "],
  [/[~≈](?=\d)/g, "about "],
  [/\s*≈\s*/g, " about "],
  [/\s*±\s*/g, " plus or minus "],
  [/\s*≥\s*/g, " at least "],
  [/\s*≤\s*/g, " at most "],
  [/\s*≠\s*/g, " is not "],
  // Long identifiers: SCREAMING_CASE and snake_case, and camelCase with three or more parts.
  [/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, (m) => words(m)],
  [/\b[a-z]+(?:[A-Z][a-z0-9]+){3,}\b/g, (m) => words(m)],
  [/\b(?:[A-Z][a-z0-9]+){4,}\b/g, (m) => words(m)],
];

/** Written text → the way it is said. Leaves plain prose untouched. */
export function normaliseForSpeech(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to as string);
  return out
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

const READABLE_CODE = /^[\w.\-/@:=]+(?: [\w.\-/@:=]+){0,3}$/;

/** Inline code is read when it is short and word-like ("git status", "useState"); otherwise it is pointed to. */
export function readInlineCode(code: string): string {
  const text = code.trim().replace(/\(\)$/, "");
  if (text.length <= 32 && READABLE_CODE.test(text) && !/-{2,}|\w-\w+-\w+-\w/.test(text))
    return normaliseForSpeech(text);
  return "the code on screen";
}

const GREEK = "alpha beta gamma delta epsilon theta lambda mu pi sigma tau phi omega".split(" ");
const FUNCTIONS = new Set("sin cos tan log ln exp lim max min".split(" "));

const MATHS: Rule[] = [
  [/\\left|\\right|\\,|;|\\!/g, " "],
  [/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, " $1 over $2 "],
  [/\\sqrt\{([^{}]+)\}/g, " the square root of $1 "],
  [/\^2(?!\d)|\^\{2\}/g, " squared "],
  [/\^3(?!\d)|\^\{3\}/g, " cubed "],
  [/\^\{([^{}]+)\}|\^(\w)/g, (_m, a, b) => ` to the power of ${a ?? b} `],
  [new RegExp(`\\\\(${GREEK.join("|")})\\b`, "g"), " $1 "],
  [/\\(?:times|cdot)\b/g, " times "],
  [/\\pm\b/g, " plus or minus "],
  [/\\(?:geq|ge)\b|≥/g, " is at least "],
  [/\\(?:leq|le)\b|≤/g, " is at most "],
  [/\\(?:neq|ne)\b|≠/g, " is not "],
  [/\\approx\b|≈/g, " is about "],
  [/=/g, " equals "],
  [/\+/g, " plus "],
  [/(?<=\s|^)-(?=\s)/g, " minus "],
  [/</g, " is less than "],
  [/>/g, " is greater than "],
];

/** Short TeX read aloud ("E equals m c squared"); anything more complex is "a formula". */
export function readMaths(tex: string): string {
  if (tex.length > 60) return "a formula";
  // Runs of up to three letters are separate symbols ("mc" → "m c"), except function names and commands.
  let out = tex.replace(/(?<![\\\w])([a-zA-Z]{2,3})(?!\w)/g, (m) => (FUNCTIONS.has(m) ? m : m.split("").join(" ")));
  for (const [re, to] of MATHS) out = out.replace(re, to as string);
  out = out.replace(/\s+/g, " ").trim();
  return !out || /[\\{}^_&]/.test(out) ? "a formula" : out;
}

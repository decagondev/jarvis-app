// Replies written for the ear (S40): asks a model the same ten questions as a typed turn and as spoken turns in
// each voice style, then measures what a listener would hear. Any OpenAI-compatible endpoint works:
//
//   node scripts/eval/voice-style-eval.mjs --base http://localhost:11434/v1 --model llama3.2 [--key sk-...] [--out r.json]
//
// It sends only the prompts below, which hold nothing personal.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SYSTEM_PROMPT } from "../../src/shared/assistant/defaults.ts";
import { voiceGuidance } from "../../src/shared/assistant/voice-style.ts";
import { toSpeakable } from "../../src/shared/speech/speakable.ts";

export const PROMPTS = [
  "What's the capital of Australia?",
  "Write a Python function that checks whether a string is a palindrome.",
  "Compare the planets Mercury, Venus and Mars in a table: size, day length and moons.",
  "How do I undo my last git commit but keep the changes?",
  "Give me a recipe for pancakes.",
  "What is the quadratic formula?",
  "Where can I read the official React documentation?",
  "Explain what a REST API is.",
  "What are the pros and cons of electric cars?",
  "Show me a SQL query that finds the ten most recent orders.",
];

/** Characters a speech engine would stumble on, left in the text it is given. */
const LEFTOVER = /[*#`|_~<>[\]{}\\^=$]|\p{Extended_Pictographic}/gu;
const WORDS_PER_MINUTE = 160;

const words = (s) => s.split(/\s+/).filter(Boolean).length;

/** What a listener would hear of one reply. */
export function measure(reply) {
  const spoken = toSpeakable(reply);
  const firstSentence = spoken.split(/(?<=[.!?])\s/)[0] ?? "";
  return {
    chars: reply.length,
    spokenWords: words(spoken),
    spokenSeconds: Math.round((words(spoken) / WORDS_PER_MINUTE) * 60),
    leftoverSymbols: (spoken.match(LEFTOVER) ?? []).length,
    markdownSymbols: (reply.match(LEFTOVER) ?? []).length,
    firstSentenceWords: words(firstSentence),
    // Sentences pointing at the screen: the spoken notes (S41) and the model's own mentions.
    screenNotes: (spoken.match(/\bon (?:the )?screen\b/gi) ?? []).length,
  };
}

/** The mean of each measure over a set of replies, to one decimal place. */
export function summarise(rows) {
  const keys = Object.keys(rows[0] ?? {});
  return Object.fromEntries(
    keys.map((k) => [k, Math.round((rows.reduce((n, r) => n + r[k], 0) / rows.length) * 10) / 10]),
  );
}

export const VARIANTS = {
  typed: DEFAULT_SYSTEM_PROMPT,
  conversational: `${DEFAULT_SYSTEM_PROMPT}\n\n${voiceGuidance("conversational")}`,
  brief: `${DEFAULT_SYSTEM_PROMPT}\n\n${voiceGuidance("brief")}`,
};

async function ask(base, model, key, system, prompt) {
  const res = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const body = await res.json();
  return body.choices?.[0]?.message?.content ?? "";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const base = arg("base");
  const model = arg("model");
  if (!base || !model) {
    console.error(
      "Usage: node scripts/eval/voice-style-eval.mjs --base <url> --model <id> [--key <key>] [--out <file>]",
    );
    process.exit(2);
  }
  const results = {};
  for (const [variant, system] of Object.entries(VARIANTS)) {
    const replies = [];
    for (const prompt of PROMPTS) {
      const reply = await ask(base, model, arg("key"), system, prompt);
      replies.push({ prompt, reply, ...measure(reply) });
      process.stderr.write(".");
    }
    results[variant] = { mean: summarise(replies.map(({ prompt, reply, ...m }) => m)), replies };
  }
  process.stderr.write("\n");
  console.table(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.mean])));
  const out = arg("out");
  if (out) writeFileSync(out, JSON.stringify({ model, results }, null, 2));
}

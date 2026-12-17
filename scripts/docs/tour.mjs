// `pnpm docs:screenshots`: repeatable screenshots of the key screens (S29). Runs the real-browser app audit
// (local Worker, fake provider, throwaway account) with screenshots on, keeps the curated ones below in
// docs/screenshots/, writes docs/screenshots/index.json for the site's gallery, and refreshes the README tour.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { latencySnapshot } from "../site/showcase.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
export const OUT = join(ROOT, "docs/screenshots");
export const DEMOS = join(ROOT, "docs/demos");
export const LATENCY_SOURCE =
  "From the app audit's own turns on localhost: a stand-in model provider and a recording stand-in for the browser's speech, so these times show how the page reads, not how fast any real provider is. Real numbers replace them when the owner exports usage from Settings → Usage on the live app and runs pnpm site:latency on the CSV.";

/** The tour, in order. `shot` is the audit's screenshot name. */
export const TOUR = [
  {
    shot: "chat-light-1280",
    title: "Chat",
    caption: "Replies stream in as Markdown, with the model, connection and time to first token under each one.",
  },
  {
    shot: "rich-reply-light-1280",
    title: "Rich replies",
    caption:
      "Headings, task lists, footnotes, scrolling tables and code blocks with syntax highlighting, line numbers, wrap and Copy.",
  },
  {
    shot: "rich-drawn-light-1280",
    title: "Code, diagrams and maths",
    caption:
      "Highlighted code in many languages, Mermaid diagrams drawn in place with a text alternative, and maths by KaTeX.",
  },
  {
    shot: "voice-speaking-light-1280",
    title: "Talking to Jarvis",
    caption:
      "Hold Space or the mic to talk. Jarvis reads the reply aloud, highlighting each sentence, with captions of both sides.",
  },
  {
    shot: "hands-free-light-1280",
    title: "Hands-free",
    caption: "Hands-free listens on the device and sends when you pause, then listens again after the reply.",
  },
  {
    shot: "wake-word-light-1280",
    title: "Wake word",
    caption: "Say “Hey Jarvis”. The wake word runs on the device; nothing is sent until it hears it.",
  },
  {
    shot: "tools-light-1280",
    title: "Tools and fallbacks",
    caption:
      "Tool calls show above the reply. A rate-limited model hands the turn to the assistant's fallback, and the reply says so.",
  },
  {
    shot: "memory-light-1280",
    title: "Memory",
    caption: "Jarvis remembers only when asked, through a visible tool. Settings → Memory edits, deletes and clears.",
  },
  {
    shot: "web-light-1280",
    title: "Web skills",
    caption: "Weather, web pages and search, fetched by the Worker behind the SSRF guard and fenced as untrusted.",
  },
  {
    shot: "providers-light-1280",
    title: "Providers",
    caption:
      "Bring your own models: OpenAI, Anthropic, OpenRouter, Groq, xAI, Ollama or any OpenAI-compatible API. Keys are sealed at rest.",
  },
  {
    shot: "voice-settings-light-1280",
    title: "Voice settings",
    caption: "Choose speech-to-text and text-to-speech engines, voices, speed and when replies are spoken.",
  },
  {
    shot: "assistants-light-1280",
    title: "Assistants",
    caption: "Personas with their own instructions, model, voice, tools, memory and fallback models.",
  },
  {
    shot: "usage-light-1280",
    title: "Usage",
    caption: "Tokens, estimated cost and p50/p95 latency by provider, model and day, with CSV export.",
  },
  {
    shot: "library-light-1280",
    title: "Conversation library",
    caption:
      "Pin conversations, search every message with highlighted snippets, export to Markdown or JSON, and automatic titles.",
  },
  {
    shot: "versions-light-1280",
    title: "Edit, regenerate and compare",
    caption: "Edit a message, regenerate a reply or ask another model, and step between the versions of each answer.",
  },
  {
    shot: "attachments-light-1280",
    title: "Attachments",
    caption:
      "Attach images and files; images go only to models that can see them, and are stored for their owner only.",
  },
  {
    shot: "palette-light-1280",
    title: "Command palette",
    caption: "Ctrl/⌘ + K reaches every action by keyboard. Press ? for the shortcuts.",
  },
  {
    shot: "shell-dark-360",
    title: "Phone, dark theme",
    caption: "The same app at phone width in the dark theme, installable as an app.",
  },
];

export const START = "<!-- tour:start -->";
export const END = "<!-- tour:end -->";

/** The README's tour section, from the screenshot index. */
export function tourMarkdown(index) {
  const rows = index.map(
    (e) =>
      `### ${e.title}\n\n${e.caption}\n\n<img src="docs/screenshots/${e.file}" alt="${e.title}: ${e.caption.replace(/"/g, "&quot;")}" width="${e.width === 360 ? 240 : 720}">\n`,
  );
  return `${START}\n<!-- Generated by \`pnpm docs:screenshots\`; edit scripts/docs/tour.mjs, not this section. -->\n\n${rows.join("\n")}\n${END}`;
}

/** Puts `section` between the README's markers, or appends a "Tour" heading and the section if there are none. */
export function replaceTour(readme, section) {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a >= 0 && b > a) return readme.slice(0, a) + section + readme.slice(b + END.length);
  return `${readme.trimEnd()}\n\n## Tour\n\n${section}\n`;
}

/** The index entry for a tour stop: its file, title, caption, theme and width. */
export function indexEntry(stop) {
  const m = /-(light|dark)-(\d+)$/.exec(stop.shot);
  return {
    file: `${stop.shot}.png`,
    title: stop.title,
    caption: stop.caption,
    theme: m?.[1] ?? "light",
    width: Number(m?.[2] ?? 1280),
  };
}

/**
 * The demo index after a run (S47): clips recorded this time replace their earlier entry in place, new ones
 * are added at the end, and earlier clips this run skipped (say, with `--no-workers-ai`) are kept.
 */
export function mergeDemos(previous, fresh) {
  const byFile = new Map(fresh.map((d) => [d.file, d]));
  const kept = previous.map((d) => byFile.get(d.file) ?? d);
  const known = new Set(previous.map((d) => d.file));
  return [...kept, ...fresh.filter((d) => !known.has(d.file))];
}

function main() {
  const tmp = mkdtempSync(join(tmpdir(), "jarvis-tour-"));
  const demoTmp = mkdtempSync(join(tmpdir(), "jarvis-demos-"));
  // Extra arguments go to the audit, e.g. `pnpm docs:screenshots -- --no-workers-ai`.
  const extra = process.argv.slice(2).filter((a) => a !== "--");
  const run = spawnSync(
    process.execPath,
    [join(ROOT, "scripts/app/audit.mjs"), "--shots", tmp, "--demos", demoTmp, ...extra],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (run.status !== 0) throw new Error("The app audit failed, so no screenshots were kept.");
  mkdirSync(OUT, { recursive: true });
  const index = [];
  for (const stop of TOUR) {
    const from = join(tmp, `${stop.shot}.png`);
    const to = join(OUT, `${stop.shot}.png`);
    // With `--no-workers-ai` the audit skips the server voice flows; their earlier screenshots are kept.
    if (existsSync(from)) copyFileSync(from, to);
    else if (extra.includes("--no-workers-ai") && existsSync(to)) console.log(`  - kept the earlier ${stop.shot}`);
    else throw new Error(`The audit took no screenshot named ${stop.shot}`);
    index.push(indexEntry(stop));
  }
  writeFileSync(join(OUT, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  const readmePath = join(ROOT, "README.md");
  writeFileSync(readmePath, replaceTour(readFileSync(readmePath, "utf8"), tourMarkdown(index)));
  // S35: the demo clips and their transcripts, and a latency snapshot from the audit's usage export.
  mkdirSync(DEMOS, { recursive: true });
  const fresh = JSON.parse(readFileSync(join(demoTmp, "index.json"), "utf8"));
  for (const d of fresh) copyFileSync(join(demoTmp, d.file), join(DEMOS, d.file));
  const indexPath = join(DEMOS, "index.json");
  const previous = existsSync(indexPath)
    ? JSON.parse(readFileSync(indexPath, "utf8")).filter((d) => existsSync(join(DEMOS, d.file)))
    : [];
  const demos = mergeDemos(previous, fresh);
  writeFileSync(indexPath, `${JSON.stringify(demos, null, 2)}\n`);
  const date = new Date().toISOString().slice(0, 10);
  const latency = latencySnapshot(readFileSync(join(demoTmp, "usage.csv"), "utf8"), { source: LATENCY_SOURCE, date });
  writeFileSync(join(ROOT, "site/data/latency.json"), `${JSON.stringify(latency, null, 2)}\n`);
  rmSync(tmp, { recursive: true, force: true });
  rmSync(demoTmp, { recursive: true, force: true });
  console.log(
    `Kept ${index.length} screenshots, ${demos.length} demo clips and a latency snapshot; refreshed the README tour.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

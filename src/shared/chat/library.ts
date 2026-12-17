import type { ConversationDetail } from "../validators/conversations";

// The conversation library (S45): short automatic titles, search snippets and exports.

const MAX_TITLE_WORDS = 7;
const MAX_TITLE_CHARS = 48;

/** Greetings and request phrasing that say nothing about the subject. */
const LEAD_IN =
  /^(?:(?:hey|hi|hello|ok(?:ay)?|so|um+|jarvis)\b[\s,!.]*)*(?:(?:can|could|would|will) you(?: please)?|please|i (?:want|need|would like)(?: you)? to|help me(?: to)?|tell me|let'?s)\b\s*/i;

const plain = (text: string) =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/[*_`#>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const firstSentence = (text: string) => (text.split(/(?<=[.?!])\s/)[0] ?? "").replace(/[\s.?!,;:]+$/, "");

/** At most seven words and 48 characters, cut at a word, never mid-word. */
function shorten(text: string): string {
  const words = text.split(" ").filter(Boolean).slice(0, MAX_TITLE_WORDS);
  while (words.length > 1 && words.join(" ").length > MAX_TITLE_CHARS) words.pop();
  const short = words.join(" ").slice(0, MAX_TITLE_CHARS);
  return short.replace(/[\s,;:-]+$/, "");
}

/**
 * A short title from the first exchange: the subject of the user's first message, without greetings or
 * "can you". When that leaves almost nothing ("hi"), the reply's first heading or sentence is used.
 */
export function autoTitle(user: string, reply = ""): string {
  const asked = firstSentence(plain(user).replace(LEAD_IN, ""));
  let subject = asked;
  if (subject.split(" ").filter(Boolean).length < 2) {
    const heading = reply.match(/^#{1,3}\s+(.+)$/m)?.[1];
    const answered = heading ? plain(heading) : firstSentence(plain(reply));
    if (answered) subject = answered;
  }
  const title = shorten(subject);
  return title ? title[0].toUpperCase() + title.slice(1) : "New conversation";
}

export type SearchMatch = {
  messageId: string;
  /** A short piece of the message around the match. */
  snippet: string;
  /** Where the match starts in the snippet, and its length. */
  start: number;
  length: number;
};

const BEFORE = 40;
const AFTER = 80;

/** The piece of `content` around the first case-insensitive match of `q`, or null without one. */
export function snippetFor(messageId: string, content: string, q: string): SearchMatch | null {
  const text = content.replace(/\s+/g, " ");
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || at < 0) return null;
  const from = Math.max(0, at - BEFORE);
  const to = Math.min(text.length, at + q.length + AFTER);
  const lead = from > 0 ? "…" : "";
  const snippet = `${lead}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
  return { messageId, snippet, start: lead.length + at - from, length: q.length };
}

const when = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 16);

/** A file name from the title: letters, digits and dashes only, so it is safe in a header. */
export function exportFileName(title: string, ext: "md" | "json"): string {
  const base = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${base || "conversation"}.${ext}`;
}

/**
 * The conversation as Markdown. Message text goes in as written, so code, diagrams and maths stay as their
 * source; attachments are listed by name.
 */
export function toMarkdown(c: ConversationDetail, assistantName = "Jarvis"): string {
  const parts = [`# ${c.title}`, `_Started ${when(c.createdAt)} UTC_`];
  for (const m of c.messages) {
    const who = m.role === "user" ? "You" : assistantName;
    parts.push(`## ${who} · ${when(m.createdAt)}`);
    if (m.attachments?.length) parts.push(m.attachments.map((a) => `- Attached: ${a.name}`).join("\n"));
    parts.push(m.content.trim() || "_(no text)_");
  }
  return `${parts.join("\n\n")}\n`;
}

/** The conversation as JSON: the messages and what each one used, without attachment bytes. */
export function toJson(c: ConversationDetail): string {
  return `${JSON.stringify(
    {
      id: c.id,
      title: c.title,
      createdAt: new Date(c.createdAt).toISOString(),
      updatedAt: new Date(c.updatedAt).toISOString(),
      messages: c.messages.map((m) => ({
        role: m.role,
        content: m.content,
        createdAt: new Date(m.createdAt).toISOString(),
        ...(m.partial ? { partial: true } : {}),
        ...(m.modelId ? { model: m.modelId } : {}),
        ...(m.tools?.length ? { tools: m.tools.map((t) => t.name) } : {}),
        ...(m.attachments?.length
          ? { attachments: m.attachments.map((a) => ({ name: a.name, kind: a.kind, size: a.size })) }
          : {}),
      })),
    },
    null,
    2,
  )}\n`;
}

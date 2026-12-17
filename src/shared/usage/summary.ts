// The usage dashboard's numbers (S26), from raw events. Pure, so the Worker and tests share it.

export type UsageKind = "chat" | "stt" | "tts";

export type UsageEvent = {
  id: string;
  kind: UsageKind;
  transport: "server" | "browser";
  provider: string;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  audioSeconds: number | null;
  characters: number | null;
  ttftMs: number | null;
  totalMs: number | null;
  firstAudioMs: number | null;
  /** Images and files sent with a chat turn (S44); absent on older events. */
  attachments?: number | null;
  /** What made a chat turn (S46): a new message, an edit or a regenerated reply; absent on older events. */
  action?: "send" | "edit" | "regenerate" | null;
  costUsd: number | null;
  createdAt: number;
};

/** p50 and p95 by nearest rank; null when there are no samples. */
export type Percentiles = { p50: number | null; p95: number | null; samples: number };

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

const spread = (values: (number | null)[]): Percentiles => {
  const v = values.filter((x): x is number => typeof x === "number");
  return { p50: percentile(v, 50), p95: percentile(v, 95), samples: v.length };
};

/** A sum of estimates: `costUsd` adds the known ones, `unpriced` counts the events with no estimate. */
type Cost = { costUsd: number; unpriced: number };

export type ModelRow = Cost & {
  provider: string;
  model: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  ttft: Percentiles;
  total: Percentiles;
  firstAudio: Percentiles;
};

export type SpeechRow = Cost & {
  kind: "stt" | "tts";
  engine: string;
  requests: number;
  audioSeconds: number;
  characters: number;
  /** Server text-to-speech only (S43): from the request to the provider's audio starting. */
  firstAudio: Percentiles;
};

export type DayRow = Cost & { day: string; turns: number; inputTokens: number; outputTokens: number; speech: number };

export type UsageSummary = {
  totals: Cost & {
    turns: number;
    inputTokens: number;
    outputTokens: number;
    audioSeconds: number;
    characters: number;
    attachments: number;
    /** Chat turns that regenerated a reply, and that resent an edited message (S46). */
    regenerations: number;
    edits: number;
    ttft: Percentiles;
    total: Percentiles;
    firstAudio: Percentiles;
  };
  byModel: ModelRow[];
  bySpeech: SpeechRow[];
  byDay: DayRow[];
};

const addCost = (row: Cost, e: UsageEvent) => {
  if (e.costUsd === null) row.unpriced++;
  else row.costUsd += e.costUsd;
};

const roundCost = <T extends Cost>(row: T): T => ({ ...row, costUsd: Math.round(row.costUsd * 1e6) / 1e6 });

/** The calendar day of a time in a time zone, as YYYY-MM-DD. */
export function dayKey(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

export function summarizeUsage(events: UsageEvent[], timeZone = "UTC"): UsageSummary {
  const chats = events.filter((e) => e.kind === "chat");
  const models = new Map<string, ModelRow & { _e: UsageEvent[] }>();
  const speech = new Map<string, Omit<SpeechRow, "firstAudio"> & { _e: UsageEvent[] }>();
  const days = new Map<string, DayRow>();
  const totals = {
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    audioSeconds: 0,
    characters: 0,
    attachments: 0,
    regenerations: 0,
    edits: 0,
    costUsd: 0,
    unpriced: 0,
  };
  for (const e of events) {
    addCost(totals, e);
    const day = dayKey(e.createdAt, timeZone);
    let d = days.get(day);
    if (!d) {
      d = { day, turns: 0, inputTokens: 0, outputTokens: 0, speech: 0, costUsd: 0, unpriced: 0 };
      days.set(day, d);
    }
    addCost(d, e);
    if (e.kind === "chat") {
      totals.turns++;
      totals.inputTokens += e.inputTokens ?? 0;
      totals.outputTokens += e.outputTokens ?? 0;
      totals.attachments += e.attachments ?? 0;
      if (e.action === "regenerate") totals.regenerations++;
      if (e.action === "edit") totals.edits++;
      d.turns++;
      d.inputTokens += e.inputTokens ?? 0;
      d.outputTokens += e.outputTokens ?? 0;
      const key = `${e.provider}\u0000${e.model ?? ""}`;
      let m = models.get(key);
      if (!m) {
        const none = { p50: null, p95: null, samples: 0 };
        m = {
          provider: e.provider,
          model: e.model ?? "unknown",
          turns: 0,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          unpriced: 0,
          ttft: none,
          total: none,
          firstAudio: none,
          _e: [],
        };
        models.set(key, m);
      }
      m.turns++;
      m.inputTokens += e.inputTokens ?? 0;
      m.outputTokens += e.outputTokens ?? 0;
      addCost(m, e);
      m._e.push(e);
    } else {
      d.speech++;
      totals.audioSeconds += e.audioSeconds ?? 0;
      totals.characters += e.characters ?? 0;
      const key = `${e.kind}\u0000${e.provider}`;
      let s = speech.get(key);
      if (!s) {
        s = {
          kind: e.kind,
          engine: e.provider,
          requests: 0,
          audioSeconds: 0,
          characters: 0,
          costUsd: 0,
          unpriced: 0,
          _e: [],
        };
        speech.set(key, s);
      }
      s.requests++;
      s.audioSeconds += e.audioSeconds ?? 0;
      s.characters += e.characters ?? 0;
      addCost(s, e);
      s._e.push(e);
    }
  }
  const byModel = [...models.values()]
    .map(({ _e, ...m }) =>
      roundCost({
        ...m,
        ttft: spread(_e.map((e) => e.ttftMs)),
        total: spread(_e.map((e) => e.totalMs)),
        firstAudio: spread(_e.map((e) => e.firstAudioMs)),
      }),
    )
    .sort((a, b) => b.costUsd - a.costUsd || b.turns - a.turns);
  return {
    totals: roundCost({
      ...totals,
      audioSeconds: Math.round(totals.audioSeconds * 10) / 10,
      ttft: spread(chats.map((e) => e.ttftMs)),
      total: spread(chats.map((e) => e.totalMs)),
      firstAudio: spread(chats.map((e) => e.firstAudioMs)),
    }),
    byModel,
    bySpeech: [...speech.values()]
      .map(({ _e, ...s }) => roundCost({ ...s, firstAudio: spread(_e.map((e) => e.firstAudioMs)) }))
      .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests),
    byDay: [...days.values()].map(roundCost).sort((a, b) => b.day.localeCompare(a.day)),
  };
}

const CSV_COLUMNS = [
  "time",
  "kind",
  "transport",
  "provider",
  "model",
  "input_tokens",
  "output_tokens",
  "audio_seconds",
  "characters",
  "ttft_ms",
  "total_ms",
  "first_audio_ms",
  "estimated_cost_usd",
  "attachments",
  "action",
] as const;

/** One CSV cell: quoted when needed, and a leading = + - @ is defused so spreadsheets don't run it. */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function usageCsv(events: UsageEvent[]): string {
  const rows = events.map((e) =>
    [
      new Date(e.createdAt).toISOString(),
      e.kind,
      e.transport,
      e.provider,
      e.model,
      e.inputTokens,
      e.outputTokens,
      e.audioSeconds,
      e.characters,
      e.ttftMs,
      e.totalMs,
      e.firstAudioMs,
      e.costUsd,
      e.attachments ?? null,
      e.action ?? null,
    ]
      .map(csvCell)
      .join(","),
  );
  return `${[CSV_COLUMNS.join(","), ...rows].join("\r\n")}\r\n`;
}

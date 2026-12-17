import { describe, expect, it } from "vitest";
import { chatCost, chatPrice, sttCost, ttsCost } from "./prices";
import { csvCell, dayKey, percentile, summarizeUsage, type UsageEvent, usageCsv } from "./summary";

describe("price estimates (S26)", () => {
  it("prefers the provider's published price, then the table, and knows local models are free", () => {
    expect(chatPrice("openrouter", "x/y", { inputPerMTok: 1, outputPerMTok: 2 })).toEqual({
      inputPerMTok: 1,
      outputPerMTok: 2,
    });
    expect(chatPrice("openai", "gpt-4o-mini-2024-07-18")).toEqual({ inputPerMTok: 0.15, outputPerMTok: 0.6 });
    expect(chatPrice("openai", "gpt-4o")).toEqual({ inputPerMTok: 2.5, outputPerMTok: 10 });
    expect(chatPrice("anthropic", "claude-sonnet-4-5")).toEqual({ inputPerMTok: 3, outputPerMTok: 15 });
    expect(chatPrice("ollama", "llama3.2")).toEqual({ inputPerMTok: 0, outputPerMTok: 0 });
    expect(chatPrice("custom", "gpt-4o")).toBeNull();
    expect(chatPrice("openai", "some-new-model")).toBeNull();
  });

  it("estimates a turn's cost, or none without a price or token counts", () => {
    expect(chatCost("openai", "gpt-4o", { input: 1_000_000, output: 100_000 })).toBe(3.5);
    expect(chatCost("openai", "gpt-4o", { input: 1200, output: 300 })).toBe(0.006);
    expect(chatCost("openai", "gpt-4o", { input: null, output: 10 })).toBeNull();
    expect(chatCost("custom", "x", { input: 1, output: 1 })).toBeNull();
  });

  it("estimates speech by audio minute and by character", () => {
    expect(sttCost("openai", 120)).toBe(0.012);
    expect(sttCost("openai", null)).toBeNull();
    expect(sttCost("mystery", 60)).toBeNull();
    expect(ttsCost("openai", 1000)).toBe(0.015);
    expect(ttsCost("workers-ai", 1000)).toBeNull();
  });
});

const base: UsageEvent = {
  id: "e",
  kind: "chat",
  transport: "server",
  provider: "openai",
  model: "gpt-4o",
  inputTokens: 100,
  outputTokens: 50,
  audioSeconds: null,
  characters: null,
  ttftMs: 300,
  totalMs: 1000,
  firstAudioMs: null,
  costUsd: 0.001,
  createdAt: Date.UTC(2026, 11, 15, 23, 30),
};
const ev = (over: Partial<UsageEvent>): UsageEvent => ({ ...base, ...over });

describe("the usage summary (S26)", () => {
  it("takes nearest-rank percentiles", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    const hundred = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
  });

  it("groups by provider and model, with latency percentiles and partial cost sums", () => {
    const s = summarizeUsage([
      ev({ id: "1", ttftMs: 200, totalMs: 900, firstAudioMs: 700 }),
      ev({ id: "2", ttftMs: 400, totalMs: 1100, costUsd: null }),
      ev({ id: "3", provider: "ollama", model: "llama3.2", transport: "browser", costUsd: 0, ttftMs: 100 }),
      ev({
        id: "4",
        kind: "tts",
        provider: "openai",
        model: null,
        characters: 1000,
        costUsd: 0.015,
        ttftMs: null,
        firstAudioMs: 350,
      }),
      ev({ id: "5", kind: "stt", provider: "workers-ai", model: null, audioSeconds: 30, costUsd: 0.00025 }),
    ]);
    expect(s.totals).toMatchObject({ turns: 3, inputTokens: 300, outputTokens: 150, costUsd: 0.01625, unpriced: 1 });
    expect(s.totals.ttft).toEqual({ p50: 200, p95: 400, samples: 3 });
    expect(s.totals.firstAudio).toEqual({ p50: 700, p95: 700, samples: 1 });
    const gpt = s.byModel.find((m) => m.model === "gpt-4o");
    expect(gpt).toMatchObject({ turns: 2, costUsd: 0.001, unpriced: 1, ttft: { p50: 200, p95: 400, samples: 2 } });
    expect(s.byModel.map((m) => m.provider)).toEqual(["openai", "ollama"]);
    expect(s.bySpeech).toEqual([
      {
        kind: "tts",
        engine: "openai",
        requests: 1,
        audioSeconds: 0,
        characters: 1000,
        costUsd: 0.015,
        unpriced: 0,
        firstAudio: { p50: 350, p95: 350, samples: 1 },
      },
      {
        kind: "stt",
        engine: "workers-ai",
        requests: 1,
        audioSeconds: 30,
        characters: 0,
        costUsd: 0.00025,
        unpriced: 0,
        firstAudio: { p50: null, p95: null, samples: 0 },
      },
    ]);
  });

  it("buckets days in the page's time zone, newest first", () => {
    const events = [ev({ id: "1" }), ev({ id: "2", createdAt: Date.UTC(2026, 11, 16, 1) })];
    expect(summarizeUsage(events, "UTC").byDay.map((d) => [d.day, d.turns])).toEqual([
      ["2026-12-16", 1],
      ["2026-12-15", 1],
    ]);
    expect(summarizeUsage(events, "Europe/Paris").byDay.map((d) => [d.day, d.turns])).toEqual([["2026-12-16", 2]]);
    expect(dayKey(Date.UTC(2026, 0, 1, 3), "America/New_York")).toBe("2025-12-31");
  });

  it("exports CSV with quoting, and defuses spreadsheet formulas in text", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(12)).toBe("12");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-1+2")).toBe("'-1+2");
    const csv = usageCsv([ev({ model: "=cmd|' /C calc'!A0", costUsd: null })]);
    const [head, row] = csv.trimEnd().split("\r\n");
    expect(head).toBe(
      "time,kind,transport,provider,model,input_tokens,output_tokens,audio_seconds,characters,ttft_ms,total_ms,first_audio_ms,estimated_cost_usd,attachments,action",
    );
    expect(row).toBe("2026-12-15T23:30:00.000Z,chat,server,openai,'=cmd|' /C calc'!A0,100,50,,,300,1000,,,,");
    expect(
      usageCsv([ev({ action: "regenerate" })])
        .trimEnd()
        .split("\r\n")[1]
        .endsWith(",regenerate"),
    ).toBe(true);
  });
});

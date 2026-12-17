// Price estimates for the usage dashboard (S26). List prices in USD as published by each provider around
// PRICES_AS_OF. They are estimates, shown as such: discounts, caching, batch rates, free tiers and plan
// allowances aren't modelled, and providers change prices. A provider's own published prices (OpenRouter's
// model list) win over this table. Local engines (Ollama, the browser) cost nothing.

export const PRICES_AS_OF = "December 2026";

export type TokenPrice = { inputPerMTok: number; outputPerMTok: number };

/** First match wins, so more specific patterns come first. Matched against the model id, case-insensitively. */
const CHAT_PRICES: { provider: string; model: RegExp; price: TokenPrice }[] = [
  { provider: "openai", model: /^gpt-5-nano/, price: { inputPerMTok: 0.05, outputPerMTok: 0.4 } },
  { provider: "openai", model: /^gpt-5-mini/, price: { inputPerMTok: 0.25, outputPerMTok: 2 } },
  { provider: "openai", model: /^gpt-5/, price: { inputPerMTok: 1.25, outputPerMTok: 10 } },
  { provider: "openai", model: /^gpt-4\.1-nano/, price: { inputPerMTok: 0.1, outputPerMTok: 0.4 } },
  { provider: "openai", model: /^gpt-4\.1-mini/, price: { inputPerMTok: 0.4, outputPerMTok: 1.6 } },
  { provider: "openai", model: /^gpt-4\.1/, price: { inputPerMTok: 2, outputPerMTok: 8 } },
  { provider: "openai", model: /^gpt-4o-mini/, price: { inputPerMTok: 0.15, outputPerMTok: 0.6 } },
  { provider: "openai", model: /^gpt-4o/, price: { inputPerMTok: 2.5, outputPerMTok: 10 } },
  { provider: "openai", model: /^o[34]-mini/, price: { inputPerMTok: 1.1, outputPerMTok: 4.4 } },
  { provider: "anthropic", model: /haiku/, price: { inputPerMTok: 1, outputPerMTok: 5 } },
  { provider: "anthropic", model: /sonnet/, price: { inputPerMTok: 3, outputPerMTok: 15 } },
  { provider: "anthropic", model: /opus/, price: { inputPerMTok: 5, outputPerMTok: 25 } },
  { provider: "groq", model: /llama-3\.1-8b/, price: { inputPerMTok: 0.05, outputPerMTok: 0.08 } },
  { provider: "groq", model: /llama-3\.3-70b/, price: { inputPerMTok: 0.59, outputPerMTok: 0.79 } },
  { provider: "xai", model: /^grok-[34]-mini/, price: { inputPerMTok: 0.3, outputPerMTok: 0.5 } },
  { provider: "xai", model: /^grok-[34]/, price: { inputPerMTok: 3, outputPerMTok: 15 } },
];

/** Providers that run on the user's own machine: no bill. */
const FREE_PROVIDERS = new Set(["ollama"]);

/** USD per audio minute (speech-to-text) and per million characters (text-to-speech), by engine. */
const STT_PER_MINUTE: Record<string, number> = { "workers-ai": 0.0005, openai: 0.006, groq: 0.04 / 60, browser: 0 };
const TTS_PER_MCHAR: Record<string, number> = { openai: 15, elevenlabs: 300, groq: 22, browser: 0 };

const round = (usd: number) => Math.round(usd * 1e6) / 1e6;

/** The price per million tokens: the provider's own (when it publishes one), else the table, else unknown. */
export function chatPrice(provider: string, model: string | null, published?: TokenPrice | null): TokenPrice | null {
  if (published) return published;
  if (FREE_PROVIDERS.has(provider)) return { inputPerMTok: 0, outputPerMTok: 0 };
  if (!model) return null;
  const m = model.toLowerCase();
  return CHAT_PRICES.find((p) => p.provider === provider && p.model.test(m))?.price ?? null;
}

/** Estimated cost of one chat turn, or null when the model's price or the token counts are unknown. */
export function chatCost(
  provider: string,
  model: string | null,
  tokens: { input: number | null; output: number | null },
  published?: TokenPrice | null,
): number | null {
  const price = chatPrice(provider, model, published);
  if (!price || tokens.input === null || tokens.output === null) return null;
  return round((tokens.input * price.inputPerMTok + tokens.output * price.outputPerMTok) / 1e6);
}

export function sttCost(engine: string, seconds: number | null): number | null {
  const rate = STT_PER_MINUTE[engine];
  return rate === undefined || seconds === null ? null : round((seconds / 60) * rate);
}

export function ttsCost(engine: string, characters: number): number | null {
  const rate = TTS_PER_MCHAR[engine];
  return rate === undefined ? null : round((characters / 1e6) * rate);
}

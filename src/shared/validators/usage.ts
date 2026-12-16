import { z } from "zod";

export const USAGE_RANGES = [7, 30, 90, 365] as const;

/** `GET /api/usage` and `/api/usage/export`: the last N days, bucketed by the page's time zone. */
export const usageQuery = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => (USAGE_RANGES as readonly number[]).includes(d), "Choose 7, 30, 90 or 365 days")
    .default(30),
  timeZone: z.string().min(1).max(64).optional(),
});

/** `POST /api/usage/first-audio`: how long a reply took to start speaking, measured on the page. */
export const firstAudioBody = z.object({
  conversationId: z.string().min(1).max(100),
  ms: z.number().int().min(0).max(120_000),
});

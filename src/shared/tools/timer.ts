import { z } from "zod";
import type { Tool } from "../ports/tools";

export const MAX_TIMER_SECONDS = 24 * 60 * 60;

/** "1 h 5 min", "90 s" and so on. */
export function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(" ") || "0 s";
}

/** A timer runs on the user's device: the loop only checks it and tells the model it is set (S23). */
export const timerTool: Tool<z.ZodObject<{ seconds: z.ZodNumber; label: z.ZodOptional<z.ZodString> }>> = {
  name: "set_timer",
  label: "Timer",
  description:
    "Set a countdown timer on the user's device. It chimes and shows a notice when it ends. Give the duration in seconds (up to 24 hours) and an optional short label.",
  schema: z.object({
    seconds: z.number().int().min(1).max(MAX_TIMER_SECONDS).describe("How long the timer runs, in seconds"),
    label: z.string().trim().max(60).optional().describe("A short name, for example pasta"),
  }),
  runs: "client",
  execute({ seconds, label }) {
    const what = `${label ? `${label} timer` : "Timer"} set for ${formatDuration(seconds)}`;
    return { content: `${what}. It will chime on the user's device when it ends.`, summary: what };
  },
};

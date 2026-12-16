import { z } from "zod";
import type { Tool } from "../ports/tools";

/** True for an IANA time zone this runtime knows, such as Europe/London. */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const datetimeTool: Tool<z.ZodObject<{ timeZone: z.ZodOptional<z.ZodString> }>> = {
  name: "get_current_time",
  label: "Date and time",
  description:
    "Get the current date, time and weekday. Uses the user's own time zone unless another IANA time zone (for example Asia/Tokyo) is given.",
  schema: z.object({
    timeZone: z.string().max(64).optional().describe("An IANA time zone; leave out for the user's own"),
  }),
  runs: "server",
  execute({ timeZone }, ctx) {
    const tz = timeZone && isTimeZone(timeZone) ? timeZone : ctx.timeZone;
    if (timeZone && tz !== timeZone) throw new Error(`Unknown time zone "${timeZone}".`);
    const now = ctx.now();
    const text = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
    return { content: `${text} (${tz})`, summary: `${text} (${tz})` };
  },
};

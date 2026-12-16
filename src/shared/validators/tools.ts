import { z } from "zod";

/** A tool call as the transcript keeps it (S23). Bounded, because browser-direct turns send it to be saved. */
export const toolRunSchema = z.object({
  id: z.string().max(200),
  name: z.string().max(64),
  runs: z.enum(["server", "client"]),
  ok: z.boolean(),
  args: z.record(z.string(), z.unknown()).nullable(),
  summary: z.string().max(200),
});

/** Reads stored tool runs, dropping anything that doesn't parse. */
export function parseToolRuns(json: string | null): z.infer<typeof toolRunSchema>[] | undefined {
  if (!json) return undefined;
  try {
    const parsed = z.array(toolRunSchema).safeParse(JSON.parse(json));
    return parsed.success && parsed.data.length ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

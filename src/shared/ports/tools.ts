// Tools a model can call (S23). A tool is plain code with a Zod schema for its arguments; the registry turns the
// schema into JSON Schema for the provider and validates every call before it runs.
import type { z } from "zod";
import type { MemoryStore } from "./memory";
import type { WebAccess } from "./web";

/** What the provider is told about a tool. */
export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export type ToolContext = {
  /** The user's IANA time zone, from the page (falls back to UTC). */
  timeZone: string;
  now: () => Date;
  signal: AbortSignal;
  /** The turn's memory scope (S24); absent where memory isn't available. */
  memory?: MemoryStore;
  /** Web access for the web tools (S25); absent where it isn't available. */
  web?: WebAccess;
  /** The device's rounded coordinates, only when the user has turned on location (S25). */
  location?: { latitude: number; longitude: number };
};

/** What a tool returns: `content` goes back to the model, `summary` is the short line shown in the transcript. */
export type ToolOutcome = { content: string; summary: string };

/**
 * A tool. `runs: "server"` tools are executed in the tool loop. `runs: "client"` tools (a timer) need the page:
 * the loop validates the call and tells the model it is done, and the page carries it out from the `tool` event.
 */
export interface Tool<S extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly schema: S;
  readonly runs: "server" | "client";
  execute(args: z.infer<S>, ctx: ToolContext): Promise<ToolOutcome> | ToolOutcome;
}

/** One call as it ran, for the transcript and the page. Arguments are only ever the validated ones. */
export type ToolRun = {
  id: string;
  name: string;
  runs: "server" | "client";
  ok: boolean;
  args: Record<string, unknown> | null;
  summary: string;
};

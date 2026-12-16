import { z } from "zod";
import type { ToolCall } from "../ports/chat";
import type { Tool, ToolContext, ToolRun, ToolSpec } from "../ports/tools";
import { calculatorTool } from "./calculator";
import { datetimeTool } from "./datetime";
import { TOOL_IDS, type ToolId } from "./ids";
import { forgetTool, recallTool, rememberTool } from "./memory";
import { timerTool } from "./timer";
import { unitsTool } from "./units";
import { fetchPageTool, weatherTool, webSearchTool } from "./web";

export const BUILT_IN_TOOLS: Record<ToolId, Tool> = {
  get_current_time: datetimeTool as Tool,
  calculate: calculatorTool as Tool,
  convert_units: unitsTool as Tool,
  set_timer: timerTool as Tool,
  remember: rememberTool as Tool,
  recall: recallTool as Tool,
  forget: forgetTool as Tool,
  get_weather: weatherTool as Tool,
  fetch_page: fetchPageTool as Tool,
  web_search: webSearchTool as Tool,
};

export type ToolExecution = { run: ToolRun; content: string };

export interface ToolRegistry {
  readonly names: readonly string[];
  specs(): ToolSpec[];
  run(call: ToolCall, ctx: ToolContext): Promise<ToolExecution>;
}

const MAX_RESULT = 4000;

function toSpec(tool: Tool): ToolSpec {
  const { $schema: _drop, ...parameters } = z.toJSONSchema(tool.schema) as Record<string, unknown>;
  return { name: tool.name, description: tool.description, parameters };
}

/**
 * The tools one turn may use: the assistant's allow-list (null = every built-in). Every call is parsed and
 * validated against the tool's schema before it runs; a failure goes back to the model as an error message.
 */
export function createToolRegistry(allowed: readonly string[] | null = null, tools = BUILT_IN_TOOLS): ToolRegistry {
  const chosen = Object.values(tools).filter((t) => !allowed || allowed.includes(t.name));
  const byName = new Map(chosen.map((t) => [t.name, t]));
  return {
    names: chosen.map((t) => t.name),
    specs: () => chosen.map(toSpec),
    async run(call, ctx) {
      const tool = byName.get(call.name);
      const fail = (message: string, args: Record<string, unknown> | null = null): ToolExecution => ({
        run: { id: call.id, name: call.name, runs: tool?.runs ?? "server", ok: false, args, summary: message },
        content: `Error: ${message}`,
      });
      if (!tool) return fail(`There is no tool called "${call.name.slice(0, 60)}".`);
      let raw: unknown;
      try {
        raw = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      } catch {
        return fail("The arguments were not valid JSON.");
      }
      const parsed = tool.schema.safeParse(raw);
      if (!parsed.success) {
        return fail(
          `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`,
        );
      }
      const args = parsed.data as Record<string, unknown>;
      try {
        const out = await tool.execute(args, ctx);
        return {
          run: { id: call.id, name: tool.name, runs: tool.runs, ok: true, args, summary: out.summary.slice(0, 200) },
          content: out.content.slice(0, MAX_RESULT),
        };
      } catch (err) {
        return fail(err instanceof Error ? err.message : "The tool failed.", args);
      }
    },
  };
}

/**
 * An allow-list without the tools this server can't run (S25: `web_search` without a search key), so a model is
 * never offered a tool that can only fail. `null` (every tool) becomes the explicit list.
 */
export function withoutUnavailable(allowed: readonly string[] | null, unavailable: readonly string[]): string[] | null {
  if (!unavailable.length) return allowed ? [...allowed] : null;
  return (allowed ?? TOOL_IDS).filter((t) => !unavailable.includes(t));
}

export const isToolId = (v: string): v is ToolId => (TOOL_IDS as readonly string[]).includes(v);

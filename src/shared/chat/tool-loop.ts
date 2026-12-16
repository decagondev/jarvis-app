// The normalised tool-call loop (S23), shared by the Worker (`/api/chat`) and browser-direct turns. Every provider
// adapter reports tool calls as `ChatEvent.tool_call`, so this loop never knows which API it is talking to.
import type { ChatEvent, ChatMessage, ChatModel, ChatRequest, ToolCall } from "../ports/chat";
import type { ToolContext, ToolRun } from "../ports/tools";
import type { ToolRegistry } from "../tools/registry";

export const MAX_TOOL_ROUNDS = 4;
/** Added to the system prompt when tools are offered, so answers that follow a tool stay short to listen to. */
export const TOOL_GUIDANCE =
  "You can call tools. Use them for the time, arithmetic, unit conversions and timers rather than guessing. After a tool runs, give the result in one or two short sentences; don't repeat the tool's raw output or describe the call.";
/** At most this many calls run from one model response; extra ones are answered with an error. */
export const MAX_CALLS_PER_ROUND = 8;

export type ToolLoopEvent = Exclude<ChatEvent, { type: "tool_call" }> | { type: "tool"; run: ToolRun };

/**
 * Streams a reply, running tool calls between model responses:
 * - text deltas pass straight through, across every round;
 * - after a response that asked for tools, each call is validated and run, a `tool` event reports it, and the
 *   results go back to the model in another round;
 * - the last round offers no tools, so the model has to answer;
 * - usage is summed and reported once, before the single terminal `done` or `error`;
 * - a model that rejects the `tools` field (a 400 before any output) is asked again without tools.
 */
export async function* runToolLoop(
  model: ChatModel,
  request: ChatRequest,
  opts: { tools: ToolRegistry | null; ctx: ToolContext; signal: AbortSignal; maxRounds?: number },
): AsyncGenerator<ToolLoopEvent> {
  const maxRounds = opts.maxRounds ?? MAX_TOOL_ROUNDS;
  let toolsOn = Boolean(opts.tools && opts.tools.names.length > 0);
  const extra: ChatMessage[] = [];
  const usage = { inputTokens: 0, outputTokens: 0, seen: false };
  const reportUsage = function* (): Generator<ToolLoopEvent> {
    if (usage.seen) yield { type: "usage", inputTokens: usage.inputTokens, outputTokens: usage.outputTokens };
  };

  for (let round = 0; round < maxRounds; round++) {
    const offerTools = toolsOn && round < maxRounds - 1;
    const req: ChatRequest = {
      ...request,
      messages: [...request.messages, ...extra],
      ...(offerTools && opts.tools
        ? { tools: opts.tools.specs(), system: [request.system, TOOL_GUIDANCE].filter(Boolean).join("\n\n") }
        : {}),
    };
    let text = "";
    const calls: ToolCall[] = [];
    let finished: Extract<ChatEvent, { type: "done" }> | null = null;
    for await (const event of model.stream(req, opts.signal)) {
      if (event.type === "delta") {
        text += event.text;
        yield event;
      } else if (event.type === "tool_call") {
        calls.push(event.call);
      } else if (event.type === "usage") {
        usage.seen = true;
        usage.inputTokens += event.inputTokens;
        usage.outputTokens += event.outputTokens;
      } else if (event.type === "error") {
        if (offerTools && event.error.kind === "bad_request" && !text && calls.length === 0) {
          toolsOn = false; // the model or server doesn't take tools: ask again without them
          finished = null;
          break;
        }
        yield* reportUsage();
        yield event;
        return;
      } else {
        finished = event;
      }
    }
    if (!finished) {
      if (!toolsOn && offerTools) {
        round--; // the retry without tools doesn't count as a round
        continue;
      }
      yield* reportUsage();
      yield { type: "done", finishReason: "aborted" };
      return;
    }
    if (calls.length === 0 || !offerTools || !opts.tools || finished.finishReason === "aborted") {
      yield* reportUsage();
      yield calls.length && finished.finishReason === "tool_calls" ? { type: "done", finishReason: "stop" } : finished;
      return;
    }

    extra.push({ role: "assistant", content: text, toolCalls: calls });
    for (const [n, call] of calls.entries()) {
      if (opts.signal.aborted) {
        yield* reportUsage();
        yield { type: "done", finishReason: "aborted" };
        return;
      }
      const result =
        n < MAX_CALLS_PER_ROUND
          ? await opts.tools.run(call, opts.ctx)
          : {
              run: {
                id: call.id,
                name: call.name,
                runs: "server" as const,
                ok: false,
                args: null,
                summary: "Too many tool calls at once.",
              },
              content: "Error: too many tool calls at once.",
            };
      yield { type: "tool", run: result.run };
      extra.push({ role: "tool", toolCallId: call.id, content: result.content });
    }
  }
  yield* reportUsage();
  yield { type: "done", finishReason: "stop" };
}

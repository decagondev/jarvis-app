// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolRun } from "../../../shared/ports/tools";
import type { ChatStreamEvent } from "../../../shared/validators/chat";
import { ToastProvider } from "../../components/Toast";
import { renderWithProviders } from "../../test-utils/render";
import { ChatPanel } from "../chat/ChatPanel";
import type { LoadFn, StreamFn } from "../chat/useChat";
import { TimersProvider } from "./timers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

const timerRun = (over: Partial<ToolRun> = {}): ToolRun => ({
  id: "call_t",
  name: "set_timer",
  runs: "client",
  ok: true,
  args: { seconds: 90, label: "tea" },
  summary: "tea timer set for 1 min 30 s",
  ...over,
});
const calcRun: ToolRun = {
  id: "call_c",
  name: "calculate",
  runs: "server",
  ok: true,
  args: { expression: "6*7" },
  summary: "6*7 = 42",
};

const reply = (tools: ToolRun[], text = "Done."): ChatStreamEvent[] => [
  {
    event: "meta",
    data: {
      conversationId: "conv1",
      title: "Hi",
      connectionId: "c1",
      connectionLabel: "Fast",
      providerKind: "groq",
      model: "m",
    },
  },
  ...tools.map((t) => ({ event: "tool", data: t }) as ChatStreamEvent),
  { event: "delta", data: { text } },
  { event: "done", data: { finishReason: "stop", ttftMs: 5, totalMs: 9 } },
];

const scripted = (events: ChatStreamEvent[]): StreamFn =>
  async function* () {
    yield* events;
  };

function renderChat(stream: StreamFn, opts: { chime?: () => void; load?: LoadFn; conversationId?: string } = {}) {
  return renderWithProviders(
    <ToastProvider>
      <TimersProvider chime={opts.chime ?? (() => {})}>
        <main>
          <ChatPanel stream={stream} load={opts.load} conversationId={opts.conversationId} empty={<p>Say hello</p>} />
        </main>
      </TimersProvider>
    </ToastProvider>,
  );
}

async function send(text = "Set a tea timer") {
  const box = screen.getByLabelText("Message Jarvis");
  fireEvent.change(box, { target: { value: text } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
}

describe("tool calls in the transcript (S23)", () => {
  it("shows each tool the reply used above it, with no accessibility violations", async () => {
    renderChat(
      scripted(
        reply([calcRun, timerRun({ id: "call_x", ok: false, args: null, summary: "Invalid arguments: seconds" })]),
      ),
    );
    await send("6 times 7?");
    const used = await screen.findByRole("list", { name: "Tools used" });
    expect(
      within(used)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Calculator: 6*7 = 42", "Timers failed: Invalid arguments: seconds"]);
    // A failed timer call is never carried out.
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("shows the tools of a saved reply after loading, without running them again", async () => {
    const load: LoadFn = async (id) => ({
      id,
      title: "Tea",
      createdAt: 1,
      updatedAt: 1,
      assistantId: null,
      pinned: false,
      messages: [
        {
          id: "u1",
          role: "user",
          content: "Tea timer",
          partial: false,
          modelId: null,
          providerKind: null,
          ttftMs: null,
          createdAt: 1,
        },
        {
          id: "a1",
          role: "assistant",
          content: "Set.",
          partial: false,
          modelId: "m",
          providerKind: "groq",
          ttftMs: 5,
          createdAt: 2,
          tools: [timerRun()],
        },
      ],
    });
    renderChat(scripted([]), { load, conversationId: "conv1" });
    expect(await screen.findByText(/tea timer set for 1 min 30 s/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
  });
});

describe("timers on this device (S23)", () => {
  it("starts a timer from the reply, counts down, then chimes, shows a notice and announces it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const chime = vi.fn();
    renderChat(scripted(reply([timerRun()])), { chime });
    // The page has been open a while before the timer is set: its countdown still starts at the full time.
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    await send();
    const timers = await screen.findByRole("region", { name: "Timers" });
    expect(within(timers).getByText("tea")).toBeTruthy();
    expect(within(timers).getByText("1:30")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(within(timers).getByText("1:00")).toBeTruthy();
    expect(chime).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(chime).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
    expect(screen.getAllByText("tea timer done (1 min 30 s).").length).toBeGreaterThanOrEqual(2); // toast + live region
  });

  it("cancels a timer before it ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const chime = vi.fn();
    renderChat(scripted(reply([timerRun()])), { chime });
    await send();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the tea timer" }));
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(chime).not.toHaveBeenCalled();
  });

  it.each([
    ["no arguments", { args: null }],
    ["a duration over a day", { args: { seconds: 100_000 } }],
    ["a fractional duration", { args: { seconds: 1.5 } }],
    ["another tool", { name: "calculate" }],
    ["a server tool", { runs: "server" as const }],
  ])("ignores a timer call with %s", async (_what, over) => {
    renderChat(scripted(reply([timerRun(over)])));
    await send();
    await screen.findByText("Done.");
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
  });
});

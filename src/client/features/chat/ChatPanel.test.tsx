// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatRequestBody, ChatStreamEvent } from "../../../shared/validators/chat";
import { ChatStartFailure } from "../../lib/chat-client";
import { renderWithProviders } from "../../test-utils/render";
import { ChatPanel } from "./ChatPanel";
import type { StreamFn } from "./useChat";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const META: ChatStreamEvent = {
  event: "meta",
  data: { connectionId: "c1", connectionLabel: "Fast", providerKind: "groq", model: "llama-x" },
};

/** A scripted stream; `gate` holds it open until released or aborted. */
function scripted(events: ChatStreamEvent[], opts: { gate?: Promise<void>; calls?: ChatRequestBody[] } = {}): StreamFn {
  return async function* (body, signal) {
    opts.calls?.push(body);
    for (const e of events) {
      if (signal.aborted) return;
      yield e;
      if (e.event === "delta" && opts.gate) {
        await Promise.race([opts.gate, new Promise((r) => signal.addEventListener("abort", r))]);
        if (signal.aborted) {
          yield { event: "done", data: { finishReason: "aborted", ttftMs: 5, totalMs: 9 } };
          return;
        }
      }
    }
  };
}

const reply = (text: string): ChatStreamEvent[] => [
  META,
  ...text.split(" ").map((w, i) => ({ event: "delta" as const, data: { text: i ? ` ${w}` : w } })),
  { event: "done", data: { finishReason: "stop", ttftMs: 120, totalMs: 400 } },
];

function renderPanel(stream: StreamFn) {
  return renderWithProviders(
    <main>
      <ChatPanel stream={stream} empty={<p>Say hello</p>} />
    </main>,
  );
}

function send(text: string) {
  const box = screen.getByLabelText("Message Jarvis");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}

describe("chat (S09)", () => {
  it("sends with Enter, streams the reply as Markdown and shows the model and first-token time", async () => {
    const calls: ChatRequestBody[] = [];
    renderPanel(scripted([...reply("Hello **there** friend")], { calls }));
    expect(screen.getByText("Say hello")).toBeTruthy();
    send("Hi Jarvis");
    const convo = await screen.findByRole("list", { name: "Conversation" });
    expect(within(convo).getByText("Hi Jarvis")).toBeTruthy();
    expect(await within(convo).findByText("there")).toBeTruthy();
    expect(convo.querySelector("strong")?.textContent).toBe("there");
    expect(await screen.findByText("llama-x · Fast · first token 120 ms")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Jarvis replied.");
    expect(calls[0]).toEqual({ messages: [{ role: "user", content: "Hi Jarvis" }] });
  });

  it("keeps Shift+Enter for new lines and sends the whole history next turn", async () => {
    const calls: ChatRequestBody[] = [];
    let n = 0;
    const stream: StreamFn = (body, signal) => scripted(reply(n++ === 0 ? "One" : "Two"), { calls })(body, signal);
    renderPanel(stream);
    const box = screen.getByLabelText("Message Jarvis") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "line" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(calls).toHaveLength(0);
    send("First");
    await screen.findByText("One");
    send("Second");
    await screen.findByText("Two");
    expect(calls[1].messages).toEqual([
      { role: "user", content: "First" },
      { role: "assistant", content: "One" },
      { role: "user", content: "Second" },
    ]);
  });

  it("stops a streaming reply, keeping what arrived", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    renderPanel(scripted(reply("Partial answer here"), { gate }));
    send("Tell me a story");
    await screen.findByText("Partial");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped.")).toBeTruthy();
    expect(screen.getByText("Partial")).toBeTruthy();
    expect(screen.queryByText("answer")).toBeNull();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    release();
  });

  it("shows a friendly provider error with a settings link, and retries", async () => {
    let n = 0;
    const stream: StreamFn = (body, signal) =>
      scripted(
        n++ === 0
          ? [META, { event: "error", data: { kind: "auth", message: "x", httpStatus: 401 } }]
          : reply("Fixed now"),
      )(body, signal);
    renderPanel(stream);
    send("Hi");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("rejected your API key");
    expect(within(alert).getByRole("link", { name: "Open provider settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Fixed now")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByText("Hi")).toHaveLength(1);
  });

  it("explains a missing default model", async () => {
    const stream: StreamFn = async function* () {
      yield* [];
      throw new ChatStartFailure("no_model", "Choose a default model in Settings → Providers first.");
    };
    renderPanel(stream);
    send("Hi");
    expect((await screen.findByRole("alert")).textContent).toContain("Choose a default model");
  });

  it("never renders HTML from a reply", async () => {
    renderPanel(
      scripted([
        META,
        { event: "delta", data: { text: '<img src=x onerror="alert(1)"> <script>x()</script>' } },
        { event: "done", data: { finishReason: "stop", ttftMs: 1, totalMs: 2 } },
      ]),
    );
    send("Hi");
    const convo = await screen.findByRole("list", { name: "Conversation" });
    await waitFor(() => expect(convo.textContent).toContain("<script>"));
    expect(convo.querySelector("img, script")).toBeNull();
  });

  it("copies a reply", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderPanel(scripted(reply("Copy me")));
    send("Hi");
    fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
    await act(async () => {});
    expect(writeText).toHaveBeenCalledWith("Copy me");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("has no axe violations with a conversation", async () => {
    renderPanel(scripted(reply("All good")));
    send("Hi");
    await screen.findByText("All good");
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

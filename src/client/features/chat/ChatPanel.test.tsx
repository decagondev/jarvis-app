// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatRequestBody, ChatStreamEvent } from "../../../shared/validators/chat";
import { ChatStartFailure } from "../../lib/chat-client";
import { renderWithProviders } from "../../test-utils/render";
import { ChatPanel } from "./ChatPanel";
import type { LoadFn, StreamFn } from "./useChat";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

const META: ChatStreamEvent = {
  event: "meta",
  data: {
    conversationId: "conv1",
    title: "Hi",
    connectionId: "c1",
    connectionLabel: "Fast",
    providerKind: "groq",
    model: "llama-x",
  },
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

function renderPanel(stream: StreamFn, opts: { conversationId?: string | null; load?: LoadFn } = {}) {
  return renderWithProviders(
    <main>
      <ChatPanel stream={stream} conversationId={opts.conversationId} load={opts.load} empty={<p>Say hello</p>} />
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
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Jarvis replied.");
    expect(calls[0]).toEqual({ content: "Hi Jarvis" });
    // The new conversation now has an address, without reloading what is on screen (S11).
    expect(window.location.pathname).toBe("/c/conv1");
  });

  it("names the fallback that answered and why (S27)", async () => {
    const [meta, ...rest] = reply("Backup here");
    renderPanel(
      scripted([
        meta,
        {
          event: "fallback",
          data: {
            from: { connectionLabel: "Fast", model: "llama-x" },
            to: { connectionId: "c2", connectionLabel: "Backup", providerKind: "openai", model: "gpt-x" },
            reason: "rate_limit",
          },
        },
        ...rest,
      ]),
    );
    send("Hi");
    expect(await screen.findByText("Fallback: llama-x on Fast was rate limited, so gpt-x answered.")).toBeTruthy();
    expect(await screen.findByText(/^gpt-x · Backup/)).toBeTruthy();
  });

  it("explains a rate limit with the server's words (S27)", async () => {
    const stream: StreamFn = async function* () {
      yield* [];
      throw new ChatStartFailure(
        "rate_limited",
        "You're sending requests faster than Jarvis allows. Try again in 12 seconds.",
      );
    };
    renderPanel(stream);
    send("Hi");
    expect(await screen.findByText(/Try again in 12 seconds/)).toBeTruthy();
  });

  it("keeps Shift+Enter for new lines and continues the same conversation next turn", async () => {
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
    expect(calls[1]).toEqual({ conversationId: "conv1", content: "Second" });
    expect(screen.getByText("First")).toBeTruthy();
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

  it("retry regenerates once the server has the message, and resends when it never did (S11)", async () => {
    const calls: ChatRequestBody[] = [];
    let n = 0;
    const stream: StreamFn = async function* (body, signal) {
      calls.push(body);
      if (n++ === 0) throw new ChatStartFailure("no_model", "Choose a default model in Settings → Providers first.");
      yield* scripted(n === 2 ? [META, { event: "error", data: { kind: "network", message: "x" } }] : reply("Ok"))(
        body,
        signal,
      );
    };
    renderPanel(stream);
    send("Hi");
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Ok")).toBeTruthy();
    expect(calls).toEqual([{ content: "Hi" }, { content: "Hi" }, { conversationId: "conv1", regenerate: true }]);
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

  it("loads a saved conversation, marking stopped replies (S11)", async () => {
    const calls: ChatRequestBody[] = [];
    const load: LoadFn = async (id) => ({
      id,
      title: "Trip",
      createdAt: 1,
      updatedAt: 2,
      assistantId: null,
      pinned: false,
      messages: [
        {
          id: "u1",
          role: "user",
          content: "Where to?",
          partial: false,
          modelId: null,
          providerKind: null,
          ttftMs: null,
          createdAt: 1,
        },
        {
          id: "a1",
          role: "assistant",
          content: "Lisbon",
          partial: true,
          modelId: "llama-x",
          providerKind: "groq",
          ttftMs: 90,
          createdAt: 2,
        },
      ],
    });
    renderPanel(scripted(reply("Porto too"), { calls }), { conversationId: "c9", load });
    expect(await screen.findByText("Lisbon")).toBeTruthy();
    expect(screen.getByText("Stopped.")).toBeTruthy();
    expect(screen.getByText("llama-x · first token 90 ms")).toBeTruthy();
    send("Anywhere else?");
    expect(await screen.findByText("Porto too")).toBeTruthy();
    expect(calls[0]).toEqual({ conversationId: "c9", content: "Anywhere else?" });
  });

  it("opens a search result at the matching message: scrolled to, marked for a moment and focused (S45)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, opts?: boolean | ScrollIntoViewOptions) {
      if (typeof opts === "object" && opts.block === "center") scrolled.push(this.id);
    };
    window.history.replaceState(null, "", "/c/c9?m=u1");
    const msg = (id: string, role: "user" | "assistant", content: string) => ({
      id,
      role,
      content,
      partial: false,
      modelId: null,
      providerKind: null,
      ttftMs: null,
      createdAt: 1,
    });
    const load: LoadFn = async (id) => ({
      id,
      title: "Trip",
      createdAt: 1,
      updatedAt: 2,
      assistantId: null,
      pinned: false,
      messages: [msg("u1", "user", "Where to?"), msg("a1", "assistant", "Lisbon")],
    });
    try {
      renderPanel(scripted(reply("Porto")), { conversationId: "c9", load });
      await screen.findByText("Lisbon");
      const found = document.getElementById("m-u1");
      await waitFor(() => expect(found?.hasAttribute("data-found")).toBe(true));
      expect(scrolled).toEqual(["m-u1"]);
      expect(document.activeElement).toBe(found);
      expect(document.getElementById("m-a1")?.hasAttribute("data-found")).toBe(false);
      // Once only: more messages don't scroll back to it.
      send("And then?");
      await screen.findByText("Porto");
      expect(scrolled).toEqual(["m-u1"]);
      act(() => {
        vi.advanceTimersByTime(2600);
      });
      expect(found?.hasAttribute("data-found")).toBe(false);
    } finally {
      Element.prototype.scrollIntoView = original;
      vi.useRealTimers();
      window.history.replaceState(null, "", "/");
    }
  });

  it("ignores a message id that isn't in the conversation", async () => {
    window.history.replaceState(null, "", "/c/c9?m=nope");
    const load: LoadFn = async (id) => ({
      id,
      title: "Trip",
      createdAt: 1,
      updatedAt: 2,
      assistantId: null,
      pinned: false,
      messages: [
        {
          id: "u1",
          role: "user",
          content: "Where to?",
          partial: false,
          modelId: null,
          providerKind: null,
          ttftMs: null,
          createdAt: 1,
        },
      ],
    });
    renderPanel(scripted([]), { conversationId: "c9", load });
    await screen.findByText("Where to?");
    expect(document.querySelector("[data-found]")).toBeNull();
    window.history.replaceState(null, "", "/");
  });

  it("explains a conversation that no longer exists (S11)", async () => {
    renderPanel(scripted([]), { conversationId: "gone", load: async () => null });
    expect(await screen.findByRole("heading", { name: "That conversation no longer exists" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start a new conversation" }).getAttribute("href")).toBe("/");
  });
});

describe("attachments (S44)", () => {
  const pick = (files: File[]) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input");
    Object.defineProperty(input, "files", { value: files, configurable: true });
    fireEvent.change(input);
  };

  it("attaches a picked file as a chip, sends it with the message and shows it in the transcript", async () => {
    const calls: ChatRequestBody[] = [];
    renderPanel(scripted(reply("A plan."), { calls }));
    fireEvent.click(screen.getByRole("button", { name: "Attach an image or file" }));
    pick([new File(["# Plan"], "plan.md", { type: "text/markdown" })]);
    const chips = await screen.findByRole("list", { name: "Attachments" });
    expect(within(chips).getByText("plan.md")).toBeTruthy();
    send("Summarise this");
    await screen.findByText("A plan.");
    expect(calls[0]).toEqual({
      content: "Summarise this",
      attachments: [{ kind: "text", name: "plan.md", text: "# Plan" }],
    });
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
    const sent = screen.getByRole("list", { name: "Attached" });
    expect(within(sent).getByText("plan.md")).toBeTruthy();
  });

  it("removes a chip, says why a file can't be attached, and sends attachments alone with a short question", async () => {
    const calls: ChatRequestBody[] = [];
    renderPanel(scripted(reply("Read it."), { calls }));
    pick([new File(["a"], "a.md", { type: "text/markdown" }), new File(["x"], "clip.mp4", { type: "video/mp4" })]);
    expect((await screen.findByRole("alert")).textContent).toContain("clip.mp4 can't be attached");
    pick([new File(["b"], "b.csv", { type: "text/csv" })]);
    await screen.findByText("b.csv");
    fireEvent.click(screen.getByRole("button", { name: "Remove a.md" }));
    expect(screen.queryByText("a.md")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Read it.");
    expect(calls[0]).toEqual({
      content: "Please take a look at this file.",
      attachments: [{ kind: "text", name: "b.csv", text: "b" }],
    });
  });

  it("pastes a file from the clipboard", async () => {
    renderPanel(scripted(reply("ok")));
    const box = screen.getByLabelText("Message Jarvis");
    fireEvent.paste(box, { clipboardData: { files: [new File(["{}"], "x.json", { type: "application/json" })] } });
    expect(await screen.findByText("x.json")).toBeTruthy();
  });

  it("shows a saved message's image and file from the server", async () => {
    const load: LoadFn = async (id) => ({
      id,
      title: "Shot",
      createdAt: 1,
      updatedAt: 2,
      assistantId: null,
      pinned: false,
      messages: [
        {
          id: "u1",
          role: "user",
          content: "What's this?",
          partial: false,
          modelId: null,
          providerKind: null,
          ttftMs: null,
          createdAt: 1,
          attachments: [
            { id: "att1", kind: "image", name: "shot.png", mime: "image/png", size: 10 },
            { id: "att2", kind: "text", name: "log.txt", mime: "text/plain", size: 3 },
          ],
        },
      ],
    });
    renderPanel(scripted(reply("x")), { conversationId: "c1", load });
    const img = (await screen.findByRole("img", { name: "shot.png" })) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/api/attachments/att1");
    expect(screen.getByRole("link", { name: "log.txt" }).getAttribute("href")).toBe("/api/attachments/att2");
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAssistant } from "../../../shared/assistant/overlay";
import { TOOL_IDS } from "../../../shared/tools/ids";
import { DEFAULT_SETTINGS } from "../../../shared/validators/settings";
import { ToastProvider } from "../../components/Toast";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import { AssistantSwitcher } from "./AssistantSwitcher";
import { AssistantsSettings } from "./AssistantsSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CODER = { id: "coder", name: "Coder", systemPrompt: "Answer with code.", ttsEngine: "openai", ttsVoice: "onyx" };

const renderSettings = () =>
  renderWithProviders(
    <ToastProvider>
      <AssistantsSettings />
    </ToastProvider>,
  );

const calls = (fetchMock: ReturnType<typeof stubApi>, method: string, path: string) =>
  fetchMock.mock.calls
    .filter(([input, init]) => (init?.method ?? "GET") === method && String(input).startsWith(path))
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));

const NO_CONTRAST = { rules: { "color-contrast": { enabled: false } } };

describe("Settings → Assistants (S22)", () => {
  it("lists assistants, marking the active one, with no accessibility violations", async () => {
    stubApi({ assistants: [{ id: "jarvis", name: "Jarvis", systemPrompt: "You are Jarvis." }, CODER] });
    renderSettings();
    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => within(li).getByRole("heading").textContent)).toEqual(["JarvisActive", "Coder"]);
    expect(within(items[1]).getByText(/OpenAI, onyx/)).toBeTruthy();
    // Only the inactive one offers "Use".
    expect(within(items[0]).queryByRole("button", { name: "Use Jarvis" })).toBeNull();
    expect(within(items[1]).getByRole("button", { name: "Use Coder" })).toBeTruthy();
    expect((await axe.run(document.body, NO_CONTRAST)).violations.map((v) => v.id)).toEqual([]);
  });

  it("creates an assistant, checking the name and instructions first", async () => {
    const fetchMock = stubApi();
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "New assistant" }));
    const dialog = await screen.findByRole("dialog", { name: "New assistant" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give the assistant a name")).toBeTruthy();
    expect(within(dialog).getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    expect(calls(fetchMock, "POST", "/api/assistants")).toEqual([]);

    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "  Chef  " } });
    fireEvent.change(within(dialog).getByLabelText("Instructions"), { target: { value: "Talk about food." } });
    fireEvent.change(within(dialog).getByLabelText("Voice engine"), { target: { value: "openai" } });
    fireEvent.change(within(dialog).getByLabelText("Voice"), { target: { value: "nova" } });
    fireEvent.change(within(dialog).getByLabelText("Temperature"), { target: { value: "0.2" } });
    expect((await axe.run(dialog, NO_CONTRAST)).violations.map((v) => v.id)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Chef created.");
    const [body] = calls(fetchMock, "POST", "/api/assistants");
    expect(body).toMatchObject({
      name: "Chef",
      systemPrompt: "Talk about food.",
      temperature: 0.2,
      ttsEngine: "openai",
      ttsVoice: "nova",
      connectionId: null,
      modelId: null,
      sttEngine: null,
      wakeWord: null,
    });
    expect(await screen.findByRole("heading", { name: "Chef" })).toBeTruthy();
  });

  it("clears the voice when the voice engine changes, since voices belong to one engine", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    expect((within(dialog).getByLabelText("Voice") as HTMLSelectElement).value).toBe("onyx");
    fireEvent.change(within(dialog).getByLabelText("Voice engine"), { target: { value: "workers-ai" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Coder saved.");
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[0]).toMatchObject({
      ttsEngine: "workers-ai",
      ttsVoice: null,
    });
  });

  it("sets how much is spoken on its own and how fast (S42)", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    const limit = within(dialog).getByRole("combobox", { name: "Speak on its own" }) as HTMLSelectElement;
    const speed = within(dialog).getByRole("combobox", { name: "Speaking speed" }) as HTMLSelectElement;
    expect(limit.value).toBe("30s");
    expect([...limit.options].map((o) => o.textContent)).toEqual([
      "The first paragraph",
      "About 30 seconds",
      "Everything",
    ]);
    expect(speed.value).toBe("");
    expect([...speed.options].map((o) => o.textContent)).toEqual([
      "Use my Voice settings",
      "0.75x",
      "0.9x",
      "1x",
      "1.1x",
      "1.25x",
      "1.5x",
    ]);
    fireEvent.change(limit, { target: { value: "paragraph" } });
    fireEvent.change(speed, { target: { value: "1.25" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Coder saved.");
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[0]).toMatchObject({
      speakLimit: "paragraph",
      speechRate: 1.25,
    });
  });

  it("sets how spoken replies are written, conversational by default (S40)", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    const style = within(dialog).getByRole("combobox", { name: "Voice style" }) as HTMLSelectElement;
    expect(style.value).toBe("conversational");
    expect([...style.options].map((o) => o.textContent)).toEqual(["Conversational", "Brief", "Off"]);
    expect(style.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.change(style, { target: { value: "brief" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Coder saved.");
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[0]).toMatchObject({ voiceStyle: "brief" });
  });

  it("chooses which tools an assistant may use, saving all of them as null (S23)", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    const tools = within(dialog).getByRole("group", { name: "Tools" });
    const boxes = within(tools).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes).toHaveLength(TOOL_IDS.length);
    expect(boxes.every((b) => b.checked)).toBe(true);
    fireEvent.click(within(tools).getByRole("checkbox", { name: /^Timers/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Coder saved.");
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[0]).toMatchObject({
      tools: TOOL_IDS.filter((t) => t !== "set_timer"),
    });
    expect(await screen.findByText(new RegExp(`${TOOL_IDS.length - 1} of ${TOOL_IDS.length} tools`))).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Edit Coder" }));
    const again = await screen.findByRole("dialog", { name: "Edit Coder" });
    fireEvent.click(within(again).getByRole("checkbox", { name: /^Timers/ }));
    fireEvent.click(within(again).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[1]).toMatchObject({ tools: null }));
  });

  it("saves fallback models, checking each has a model and dropping empty rows (S27)", async () => {
    const OPENAI = {
      id: "c-openai",
      kind: "openai",
      label: "Work OpenAI",
      baseUrl: null,
      transport: "server",
      keyHint: "sk-…abcd",
      headerNames: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const DIRECT = { ...OPENAI, id: "c-direct", label: "Laptop", transport: "browser" };
    const fetchMock = stubApi({ assistants: [CODER], connections: [OPENAI, DIRECT] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    const group = within(dialog).getByRole("group", { name: "Fallback models" });
    const first = (await within(group).findByLabelText("Fallback 1 connection")) as HTMLSelectElement;
    await waitFor(() => expect(within(first).queryByRole("option", { name: /Work OpenAI/ })).toBeTruthy());
    // Browser-direct connections can't be fallbacks: the Worker runs them.
    expect(within(first).queryByRole("option", { name: /Laptop/ })).toBeNull();
    fireEvent.change(first, { target: { value: "c-openai" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Type a model for each fallback connection")).toBeTruthy();
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")).toHaveLength(0);

    fireEvent.change(within(group).getByLabelText("Fallback 1 model"), { target: { value: " gpt-x " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Coder saved.");
    expect(calls(fetchMock, "PATCH", "/api/assistants/coder")[0]).toMatchObject({
      fallbacks: [{ connectionId: "c-openai", model: "gpt-x" }],
    });
  });

  it("switches the active assistant through settings", async () => {
    const fetchMock = stubApi({ assistants: [{ id: "jarvis", name: "Jarvis", systemPrompt: "x" }, CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Use Coder" }));
    await waitFor(() => expect(calls(fetchMock, "PUT", "/api/settings")).toEqual([{ assistantId: "coder" }]));
    const items = await screen.findAllByRole("listitem");
    await waitFor(() => expect(within(items[1]).getByRole("heading").textContent).toBe("CoderActive"));
  });

  it("asks before deleting, and never offers to delete the last assistant", async () => {
    const fetchMock = stubApi({ assistants: [{ id: "jarvis", name: "Jarvis", systemPrompt: "x" }, CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Coder?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await screen.findByText("Coder deleted.");
    expect(calls(fetchMock, "DELETE", "/api/assistants/coder")).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Jarvis" })).toBeNull());
  });

  it("imports a file and says which connections had no match", async () => {
    const fetchMock = stubApi();
    renderSettings();
    await screen.findByRole("heading", { name: /Jarvis/ });
    const file = new File(
      [JSON.stringify({ format: "jarvis-assistant", version: 1, name: "Fast", systemPrompt: "Be quick.", model: {} })],
      "Fast.jarvis.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("Import an assistant file"), { target: { files: [file] } });
    await screen.findByText(/Fast imported\. No matching connection for: model \(Fast\)/);
    expect(calls(fetchMock, "POST", "/api/assistants/import")[0]).toMatchObject({ name: "Fast" });
  });

  it("refuses a file that isn't JSON without calling the server", async () => {
    const fetchMock = stubApi();
    renderSettings();
    await screen.findByRole("heading", { name: /Jarvis/ });
    const file = new File(["not json"], "x.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("Import an assistant file"), { target: { files: [file] } });
    await screen.findByText("That file isn't an assistant export.");
    expect(calls(fetchMock, "POST", "/api/assistants/import")).toEqual([]);
  });

  it("previews a server voice through the assistant, not the settings", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Preview voice of Coder" }));
    await waitFor(() => expect(calls(fetchMock, "POST", "/api/tts")[0]).toMatchObject({ assistantId: "coder" }));
  });

  it("samples the voice chosen in the form before it's saved, with its engine and connection (S43)", async () => {
    const fetchMock = stubApi({ assistants: [CODER] });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Coder" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Coder" });
    fireEvent.change(within(dialog).getByLabelText("Voice"), { target: { value: "nova" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hear this voice" }));
    await waitFor(() =>
      expect(calls(fetchMock, "POST", "/api/tts")[0]).toMatchObject({ engine: "openai", voice: "nova" }),
    );
    expect(calls(fetchMock, "POST", "/api/tts")[0]).not.toHaveProperty("assistantId");
    expect(calls(fetchMock, "PUT", "/api/assistants/coder")).toEqual([]);
  });
});

describe("assistant quick switch (S22)", () => {
  it("switches from the main screen and names a conversation's own assistant", async () => {
    const fetchMock = stubApi({
      assistants: [{ id: "jarvis", name: "Jarvis", systemPrompt: "x" }, CODER],
      conversations: [{ id: "c1", title: "Old", createdAt: 1, updatedAt: 1, assistantId: "coder", pinned: false }],
    });
    renderWithProviders(
      <ToastProvider>
        <AssistantSwitcher conversationId="c1" />
      </ToastProvider>,
    );
    const select = (await screen.findByLabelText("Assistant")) as HTMLSelectElement;
    expect(select.value).toBe("jarvis");
    expect(await screen.findByText("This conversation uses Coder.")).toBeTruthy();
    fireEvent.change(select, { target: { value: "coder" } });
    await waitFor(() => expect(calls(fetchMock, "PUT", "/api/settings")).toEqual([{ assistantId: "coder" }]));
    await waitFor(() => expect(screen.queryByText("This conversation uses Coder.")).toBeNull());
    // Rendered alone here; in the app it sits inside the main landmark.
    const rules = { ...NO_CONTRAST.rules, region: { enabled: false } };
    expect((await axe.run(document.body, { rules })).violations.map((v) => v.id)).toEqual([]);
  });
});

describe("applyAssistant (S22)", () => {
  const base = {
    ...DEFAULT_SETTINGS,
    defaultConnectionId: "c1",
    defaultModelId: "m1",
    ttsEngine: "openai" as const,
    ttsVoice: "alloy",
    ttsModel: "tts-1",
  };
  const none = {
    systemPrompt: "x",
    temperature: null,
    connectionId: null,
    modelId: null,
    sttEngine: null,
    sttConnectionId: null,
    ttsEngine: null,
    ttsConnectionId: null,
    ttsVoice: null,
    wakeWord: null,
  };

  it("keeps the settings where the assistant inherits", () => {
    expect(applyAssistant(base, none)).toEqual(base);
    expect(applyAssistant(base, null)).toBe(base);
  });

  it("lets the assistant's model, voice and wake word win", () => {
    const s = applyAssistant(base, { ...none, connectionId: "c2", modelId: "m2", ttsVoice: "nova", wakeWord: true });
    expect([s.defaultConnectionId, s.defaultModelId, s.ttsEngine, s.ttsVoice, s.ttsModel, s.wakeWord]).toEqual([
      "c2",
      "m2",
      "openai",
      "nova",
      "tts-1",
      true,
    ]);
  });

  it("lets the assistant's speaking speed win, and keeps the settings' when it has none (S42)", () => {
    expect(applyAssistant(base, { ...none, speechRate: 1.25 }).ttsRate).toBe(1.25);
    expect(applyAssistant(base, { ...none, speechRate: null }).ttsRate).toBe(base.ttsRate);
    expect(applyAssistant(base, none).ttsRate).toBe(base.ttsRate);
  });

  it("drops the settings' voice model when the assistant uses another engine", () => {
    const s = applyAssistant(base, { ...none, ttsEngine: "workers-ai", ttsVoice: null });
    expect([s.ttsEngine, s.ttsVoice, s.ttsModel]).toEqual(["workers-ai", null, null]);
    expect(applyAssistant(base, { ...none, wakeWord: false }).wakeWord).toBe(false);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/Toast";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import type { TextToSpeechEngine, VoiceEngines } from "../../voice/ports";
import { VoiceEnginesProvider } from "../../voice/VoiceEnginesContext";
import { VoiceSettings } from "./VoiceSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const engines = (browserSupported: boolean, serverSupported = true): VoiceEngines => ({
  recorder: { isSupported: () => true, start: vi.fn(), stop: vi.fn(async () => null) },
  speechToText: [
    { id: "browser", label: "b", isSupported: () => browserSupported, start: vi.fn() },
    { id: "server", label: "s", isSupported: () => serverSupported, start: vi.fn() },
  ],
  textToSpeech: [TTS, SERVER_TTS],
});

/** The speech-to-text and voice-engine radio groups both list "This browser" and "Workers AI". */
const stt = async () => within(await screen.findByRole("group", { name: "Speech-to-text" }));
const ttsGroup = async () => within(await screen.findByRole("group", { name: "Voice engine" }));

const spoken: { text: string; opts: unknown; signal: AbortSignal }[] = [];
const TTS: TextToSpeechEngine = {
  id: "browser",
  label: "voices",
  isSupported: () => true,
  voices: async () => [
    { id: "us", name: "Samantha", lang: "en-US", local: true },
    { id: "uk", name: "Daniel", lang: "en-GB", local: false },
  ],
  speak: (text, opts, signal) => {
    spoken.push({ text, opts, signal });
    return new Promise((resolve) => signal.addEventListener("abort", () => resolve()));
  },
};

const serverSpoken: { text: string; opts: unknown }[] = [];
const SERVER_TTS: TextToSpeechEngine = {
  id: "server",
  label: "server voices",
  isSupported: () => true,
  voices: vi.fn(async () => [
    { id: "alloy", name: "Alloy", lang: "", local: false },
    { id: "nova", name: "Nova", lang: "", local: false },
  ]),
  speak: async (text, opts) => {
    serverSpoken.push({ text, opts });
  },
};

const ELEVEN = {
  id: "c-eleven",
  kind: "elevenlabs",
  label: "My ElevenLabs",
  baseUrl: null,
  transport: "server",
  keyHint: "…wxyz",
  headerNames: [],
  createdAt: 1,
  updatedAt: 1,
};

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

function renderSettings(e: VoiceEngines) {
  return renderWithProviders(
    <ToastProvider>
      <VoiceEnginesProvider engines={e}>
        <main>
          <h1>Settings</h1>
          <VoiceSettings />
        </main>
      </VoiceEnginesProvider>
    </ToastProvider>,
  );
}

const puts = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith("/api/settings") && init?.method === "PUT")
    .map(([, init]) => JSON.parse(String(init?.body)));

describe("voice settings (S13, S14)", () => {
  it("lists the engines; ones needing a missing connection are disabled with a link to add one", async () => {
    stubApi();
    renderSettings(engines(true));
    const g = await stt();
    const browser = g.getByRole("radio", { name: /This browser/ }) as HTMLInputElement;
    await waitFor(() => expect(browser.checked).toBe(true));
    expect((g.getByRole("radio", { name: /Workers AI/ }) as HTMLInputElement).disabled).toBe(false);
    await waitFor(() => expect((g.getByRole("radio", { name: /^OpenAI/ }) as HTMLInputElement).disabled).toBe(true));
    expect(g.getAllByRole("link", { name: "add one" }).length).toBe(2);
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("choosing an engine with a provider picks the user's connection and offers its models", async () => {
    const fetchMock = stubApi({ connections: [OPENAI] });
    renderSettings(engines(true));
    const openai = (await stt()).getByRole("radio", { name: /^OpenAI/ }) as HTMLInputElement;
    await waitFor(() => expect(openai.disabled).toBe(false));
    fireEvent.click(openai);
    expect(openai.checked).toBe(true);
    await waitFor(() =>
      expect(puts(fetchMock)).toContainEqual({ sttEngine: "openai", sttConnectionId: "c-openai", sttModel: null }),
    );
    const model = (await screen.findByRole("combobox", { name: "Model" })) as HTMLSelectElement;
    expect([...model.options].map((o) => o.value)).toEqual([
      "gpt-4o-mini-transcribe",
      "gpt-4o-transcribe",
      "whisper-1",
    ]);
    fireEvent.change(model, { target: { value: "whisper-1" } });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ sttModel: "whisper-1" }));
    expect((screen.getByRole("combobox", { name: "Connection" }) as HTMLSelectElement).value).toBe("c-openai");
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("saves the language and the auto-send choice", async () => {
    const fetchMock = stubApi();
    renderSettings(engines(true));
    fireEvent.change(await screen.findByRole("combobox", { name: "Language you speak" }), {
      target: { value: "fr-FR" },
    });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ sttLanguage: "fr-FR" }));
    const box = screen.getByRole("checkbox", { name: /Send what I say as soon as I let go/ }) as HTMLInputElement;
    await waitFor(() => expect(box.checked).toBe(true));
    fireEvent.click(box);
    // The choice shows at once, not after the save round trip (BUG-019).
    expect(box.checked).toBe(false);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ voiceAutoSend: false }));
  });

  it("says when this browser has no recognition, so the server is used", async () => {
    stubApi();
    renderSettings(engines(false));
    expect(await screen.findByText(/Not available in this browser, so the server is used instead/)).toBeTruthy();
  });

  it("explains when voice input is unavailable altogether", async () => {
    stubApi();
    renderSettings(engines(false, false));
    expect(await screen.findByText(/Voice input isn't available here/)).toBeTruthy();
  });

  it("spoken replies: when to speak, the voice, speed saved once on release, and a preview", async () => {
    const fetchMock = stubApi();
    renderSettings(engines(true));
    const always = (await screen.findByRole("radio", { name: "Always" })) as HTMLInputElement;
    fireEvent.click(always);
    expect(always.checked).toBe(true);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ ttsAutoSpeak: "always" }));

    const voice = screen.getByRole("combobox", { name: "Voice" }) as HTMLSelectElement;
    await waitFor(() => expect(voice.options.length).toBe(3));
    expect([...voice.options].map((o) => o.text)).toEqual([
      "This browser's default voice",
      "Daniel (en-GB), online",
      "Samantha (en-US)",
    ]);
    fireEvent.change(voice, { target: { value: "uk" } });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ ttsVoice: "uk" }));

    const speed = screen.getByRole("slider", { name: /Speed/ });
    fireEvent.change(speed, { target: { value: "1.3" } });
    fireEvent.change(speed, { target: { value: "1.5" } });
    expect(puts(fetchMock).filter((p) => "ttsRate" in p)).toEqual([]);
    fireEvent.pointerUp(speed);
    await waitFor(() => expect(puts(fetchMock).filter((p) => "ttsRate" in p)).toEqual([{ ttsRate: 1.5 }]));

    fireEvent.click(screen.getByRole("button", { name: "Preview voice" }));
    expect(spoken.at(-1)?.text).toMatch(/This is how I'll sound/);
    expect(spoken.at(-1)?.opts).toMatchObject({ voice: "uk" });
    fireEvent.click(await screen.findByRole("button", { name: "Stop preview" }));
    expect(spoken.at(-1)?.signal.aborted).toBe(true);
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("says when this browser can't read replies aloud", async () => {
    stubApi();
    renderSettings({ ...engines(true), textToSpeech: [] });
    expect(await screen.findByText("This browser can't play spoken replies.")).toBeTruthy();
  });
});

describe("spoken reply engines (S16)", () => {
  it("lists the voice engines; OpenAI, ElevenLabs and Groq need a connection", async () => {
    stubApi();
    renderSettings(engines(true));
    const g = await ttsGroup();
    await waitFor(() =>
      expect((g.getByRole("radio", { name: /This browser/ }) as HTMLInputElement).checked).toBe(true),
    );
    expect((g.getByRole("radio", { name: /Workers AI/ }) as HTMLInputElement).disabled).toBe(false);
    await waitFor(() => expect((g.getByRole("radio", { name: /^OpenAI/ }) as HTMLInputElement).disabled).toBe(true));
    expect((g.getByRole("radio", { name: /^ElevenLabs/ }) as HTMLInputElement).disabled).toBe(true);
    expect((g.getByRole("radio", { name: /^Groq \(Orpheus\)/ }) as HTMLInputElement).disabled).toBe(true);
    expect(g.getAllByRole("link", { name: "add one" }).length).toBe(3);
    // The browser's voices can change pitch; the server's can't.
    expect(screen.getByRole("slider", { name: /Pitch/ })).toBeTruthy();
  });

  it("choosing OpenAI picks the connection, clears the voice, offers models and server voices, and previews", async () => {
    const fetchMock = stubApi({ connections: [OPENAI] });
    renderSettings(engines(true));
    const openai = (await ttsGroup()).getByRole("radio", { name: /^OpenAI/ }) as HTMLInputElement;
    await waitFor(() => expect(openai.disabled).toBe(false));
    fireEvent.click(openai);
    expect(openai.checked).toBe(true);
    await waitFor(() =>
      expect(puts(fetchMock)).toContainEqual({
        ttsEngine: "openai",
        ttsConnectionId: "c-openai",
        ttsModel: null,
        ttsVoice: null,
        ttsRate: 1,
      }),
    );
    const model = (await screen.findByRole("combobox", { name: "Voice model" })) as HTMLSelectElement;
    expect([...model.options].map((o) => o.value)).toEqual(["gpt-4o-mini-tts", "tts-1", "tts-1-hd"]);
    expect((screen.getByRole("combobox", { name: "Voice connection" }) as HTMLSelectElement).value).toBe("c-openai");

    const voice = screen.getByRole("combobox", { name: "Voice" }) as HTMLSelectElement;
    await waitFor(() => expect([...voice.options].map((o) => o.text)).toEqual(["Alloy", "Nova"]));
    expect(voice.value).toBe("alloy");
    fireEvent.change(voice, { target: { value: "nova" } });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ ttsVoice: "nova" }));
    expect(screen.queryByRole("slider", { name: /Pitch/ })).toBeNull();
    expect(screen.getByRole("slider", { name: /Speed/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Preview voice" }));
    await waitFor(() => expect(serverSpoken.at(-1)?.opts).toMatchObject({ voice: "nova" }));
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("Workers AI has no speed control; ElevenLabs asks for a voice from the account's list", async () => {
    stubApi({ connections: [ELEVEN] });
    renderSettings(engines(true));
    const g = await ttsGroup();
    fireEvent.click(g.getByRole("radio", { name: /Workers AI/ }));
    await waitFor(() => expect(screen.queryByRole("slider", { name: /Speed/ })).toBeNull());

    const eleven = g.getByRole("radio", { name: /^ElevenLabs/ }) as HTMLInputElement;
    await waitFor(() => expect(eleven.disabled).toBe(false));
    fireEvent.click(eleven);
    const voice = screen.getByRole("combobox", { name: "Voice" }) as HTMLSelectElement;
    await waitFor(() => expect(voice.options[0]?.text).toBe("Choose a voice"));
    expect(voice.value).toBe("");
    const speed = screen.getByRole("slider", { name: /Speed/ }) as HTMLInputElement;
    expect([speed.min, speed.max]).toEqual(["0.7", "1.2"]);
  });

  it("uses the server's voices when this browser can't speak", async () => {
    stubApi();
    renderSettings({ ...engines(true), textToSpeech: [{ ...TTS, isSupported: () => false }, SERVER_TTS] });
    expect(await screen.findByText(/Not available in this browser, so Workers AI speaks instead/)).toBeTruthy();
    const voice = screen.getByRole("combobox", { name: "Voice" }) as HTMLSelectElement;
    await waitFor(() => expect(voice.options.length).toBe(2));
    expect(screen.queryByRole("slider", { name: /Pitch/ })).toBeNull();
  });
});

describe("hands-free settings (S19)", () => {
  it("saves the pause that ends a turn and the speech detector", async () => {
    const fetchMock = stubApi();
    renderSettings(engines(true));
    const pause = (await screen.findByRole("combobox", { name: "Pause that ends what you say" })) as HTMLSelectElement;
    await waitFor(() => expect(pause.value).toBe("900"));
    fireEvent.change(pause, { target: { value: "1500" } });
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ voiceSilenceMs: 1500 }));
    const loudness = screen.getByRole("radio", { name: /Loudness only/ }) as HTMLInputElement;
    fireEvent.click(loudness);
    expect(loudness.checked).toBe(true);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ vadEngine: "energy" }));
    expect((await axe.run(document.body)).violations).toEqual([]);
  });
});

describe("barge-in setting (S20)", () => {
  it("is off by default, warns about headphones and saves when turned on", async () => {
    const fetchMock = stubApi();
    renderSettings(engines(true));
    const barge = (await screen.findByRole("checkbox", { name: /Interrupt Jarvis by speaking/ })) as HTMLInputElement;
    expect(barge.checked).toBe(false);
    expect(screen.getByText(/Use headphones/)).toBeTruthy();
    fireEvent.click(barge);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ bargeIn: true }));
  });
});

describe("wake word setting (S21)", () => {
  const WAKE = { id: "wake", label: "Hey Jarvis", isSupported: () => true, start: vi.fn() };

  it("is off by default; turning it on saves, says it runs on this device, and shows the sensitivity slider", async () => {
    const fetchMock = stubApi();
    renderSettings({ ...engines(true), wakeWord: WAKE });
    const wake = (await screen.findByRole("checkbox", { name: /Wait for “Hey Jarvis”/ })) as HTMLInputElement;
    expect(wake.checked).toBe(false);
    expect(screen.getByText(/recognised on this device: nothing is recorded or sent until it is heard/)).toBeTruthy();
    expect(screen.queryByRole("slider", { name: /Wake word sensitivity/ })).toBeNull();
    fireEvent.click(wake);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ wakeWord: true }));
    const slider = (await screen.findByRole("slider", { name: /Wake word sensitivity/ })) as HTMLInputElement;
    expect(slider.getAttribute("aria-valuetext")).toBe("0.5 (default)");
    fireEvent.change(slider, { target: { value: "0.8" } });
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(puts(fetchMock)).toContainEqual({ wakeSensitivity: 0.8 }));
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("can't be turned on where the detector can't run", async () => {
    stubApi();
    renderSettings({ ...engines(true), wakeWord: { ...WAKE, isSupported: () => false } });
    const wake = (await screen.findByRole("checkbox", { name: /Wait for “Hey Jarvis”/ })) as HTMLInputElement;
    expect(wake.disabled).toBe(true);
    expect(screen.getByText("This browser can't run the wake word detector.")).toBeTruthy();
  });
});

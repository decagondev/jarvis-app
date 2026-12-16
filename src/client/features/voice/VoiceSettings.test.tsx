// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/Toast";
import { stubApi } from "../../test-utils/fetch";
import { renderWithProviders } from "../../test-utils/render";
import type { VoiceEngines } from "../../voice/ports";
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
});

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
    const browser = (await screen.findByRole("radio", { name: /This browser/ })) as HTMLInputElement;
    await waitFor(() => expect(browser.checked).toBe(true));
    expect((screen.getByRole("radio", { name: /Workers AI/ }) as HTMLInputElement).disabled).toBe(false);
    await waitFor(() =>
      expect((screen.getByRole("radio", { name: /^OpenAI/ }) as HTMLInputElement).disabled).toBe(true),
    );
    expect(screen.getAllByRole("link", { name: "add one" }).length).toBe(2);
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("choosing an engine with a provider picks the user's connection and offers its models", async () => {
    const fetchMock = stubApi({ connections: [OPENAI] });
    renderSettings(engines(true));
    const openai = (await screen.findByRole("radio", { name: /^OpenAI/ })) as HTMLInputElement;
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
});

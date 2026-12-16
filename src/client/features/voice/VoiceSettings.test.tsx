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

const engines = (sttSupported: boolean): VoiceEngines => ({
  recorder: { isSupported: () => true, start: vi.fn(), stop: vi.fn(async () => null) },
  speechToText: [
    { id: "browser", label: "this browser's speech recognition", isSupported: () => sttSupported, start: vi.fn() },
  ],
});

function renderSettings(e: VoiceEngines) {
  return renderWithProviders(
    <ToastProvider>
      <VoiceEnginesProvider engines={e}>
        <main>
          <VoiceSettings />
        </main>
      </VoiceEnginesProvider>
    </ToastProvider>,
  );
}

describe("voice settings (S13)", () => {
  it("names the engine in use and saves the auto-send choice", async () => {
    const fetchMock = stubApi();
    renderSettings(engines(true));
    expect(screen.getByText(/Using this browser's speech recognition/)).toBeTruthy();
    const box = screen.getByRole("checkbox", { name: /Send what I say as soon as I let go/ }) as HTMLInputElement;
    await waitFor(() => expect(box.checked).toBe(true));
    fireEvent.click(box);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).endsWith("/api/settings") &&
            init?.method === "PUT" &&
            String(init.body) === '{"voiceAutoSend":false}',
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(box.checked).toBe(false));
    expect((await axe.run(document.body)).violations).toEqual([]);
  });

  it("explains when voice input is unavailable", () => {
    stubApi();
    renderSettings(engines(false));
    expect(screen.getByText(/Voice input isn't available here/)).toBeTruthy();
    expect(screen.getByText(/no built-in speech recognition/)).toBeTruthy();
  });
});

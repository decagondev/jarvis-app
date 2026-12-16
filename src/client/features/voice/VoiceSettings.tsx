import { useId, useState } from "react";
import { PROVIDER_PRESETS, type ProviderKind } from "../../../shared/providers/presets";
import { STT_ENGINES, STT_LANGUAGES, type SttEngineId } from "../../../shared/speech/stt-engines";
import type { SettingsUpdate, VAD_ENGINES } from "../../../shared/validators/settings";

type VadEngine = (typeof VAD_ENGINES)[number];

import { useToast } from "../../components/Toast";
import { Link } from "../../lib/router";
import { pickSpeechToText } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { useConnections } from "../providers/useConnections";
import { useSaveSettings, useSettings } from "../settings/useSettings";
import { voicePrefs } from "./prefs";
import { Slider, SpokenReplies } from "./SpokenReplies";

const SILENCE_CHOICES = [500, 700, 900, 1200, 1500, 2000, 3000];
const VAD_CHOICES: [VadEngine, string, string][] = [
  [
    "auto",
    "Speech model (Silero)",
    "Tells speech from background noise. Downloads about 17 MB once; falls back to loudness if it can't load.",
  ],
  ["energy", "Loudness only", "Lighter, with nothing to download, but a loud room can keep it listening."],
];

/**
 * Voice settings: the speech-to-text engine (with its connection and model), the language, and whether a
 * spoken message is sent as soon as you let go. Every change saves at once.
 */
export function VoiceSettings() {
  const engines = useVoiceEngines();
  const wakeSupported = Boolean(engines.wakeWord?.isSupported());
  const settings = useSettings();
  const connections = useConnections();
  const save = useSaveSettings();
  const toast = useToast();
  const id = useId();
  // Changes being saved show at once; the query cache catches up after its optimistic update (BUG-019).
  const [draft, setDraft] = useState<SettingsUpdate>({});
  const s = settings.data ? { ...settings.data, ...draft } : undefined;
  const chosen: SttEngineId = s?.sttEngine ?? "browser";
  const browserSupported = engines.speechToText.some((e) => e.id === "browser" && e.isSupported());
  const inUse = pickSpeechToText(engines, voicePrefs(s).prefer);
  const serverConnections = (connections.data ?? []).filter((c) => c.transport === "server");

  const update = (next: SettingsUpdate) => {
    setDraft((d) => ({ ...d, ...next }));
    save.mutate(next, {
      onError: () => toast.show("That setting could not be saved. Try again.", "error"),
      onSettled: () =>
        setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in next))) as SettingsUpdate),
    });
  };

  const chooseEngine = (engine: SttEngineId) => {
    const provider = STT_ENGINES[engine].provider;
    const conn = provider ? serverConnections.find((c) => c.kind === provider) : undefined;
    update({ sttEngine: engine, sttConnectionId: conn?.id ?? null, sttModel: null });
  };

  const current = STT_ENGINES[chosen];
  const providerConnections = current.provider ? serverConnections.filter((c) => c.kind === current.provider) : [];

  return (
    <div className="flex flex-col gap-8">
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 text-base font-semibold">Speech-to-text</legend>
        <p className="m-0 text-sm text-muted">
          {inUse.engine ? (
            <>
              Hold the microphone button next to the message box, or hold the Space bar when you're not typing, and let
              go when you've finished. Escape cancels.
            </>
          ) : (
            <>
              <strong className="text-ink">Voice input isn't available here.</strong> {inUse.reason}
            </>
          )}
        </p>
        {Object.values(STT_ENGINES).map((engine) => {
          const needsConnection = engine.provider && !serverConnections.some((c) => c.kind === engine.provider);
          const unsupported = engine.runs === "browser" && !browserSupported;
          return (
            <label key={engine.id} className="flex items-start gap-2">
              <input
                type="radio"
                name={`${id}-engine`}
                className="mt-1"
                value={engine.id}
                checked={chosen === engine.id}
                disabled={Boolean(needsConnection)}
                aria-describedby={`${id}-${engine.id}-help`}
                onChange={() => chooseEngine(engine.id)}
              />
              <span>
                {engine.label}
                <span id={`${id}-${engine.id}-help`} className="block text-sm text-muted">
                  {engine.description}
                  {unsupported ? " Not available in this browser, so the server is used instead." : ""}
                  {needsConnection ? (
                    <>
                      {" "}
                      Needs a connection to {PROVIDER_PRESETS[engine.provider as ProviderKind].label}:{" "}
                      <Link to="/settings/providers">add one</Link>.
                    </>
                  ) : null}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>

      {current.provider || current.models.length > 1 ? (
        <div className="flex flex-col gap-4 sm:flex-row">
          {current.provider ? (
            <label className="flex flex-1 flex-col gap-1">
              <span className="font-semibold">Connection</span>
              <select
                className="input"
                value={s?.sttConnectionId ?? ""}
                onChange={(e) => update({ sttConnectionId: e.target.value || null })}
              >
                {s?.sttConnectionId ? null : <option value="">Choose a connection</option>}
                {providerConnections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {current.models.length > 1 ? (
            <label className="flex flex-1 flex-col gap-1">
              <span className="font-semibold">Model</span>
              <select
                className="input"
                value={s?.sttModel && current.models.includes(s.sttModel) ? s.sttModel : current.models[0]}
                onChange={(e) => update({ sttModel: e.target.value })}
              >
                {current.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      <label className="flex flex-col gap-1 sm:max-w-xs">
        <span className="font-semibold">Language you speak</span>
        <select
          className="input"
          value={s?.sttLanguage ?? ""}
          onChange={(e) => update({ sttLanguage: e.target.value || null })}
        >
          <option value="">Detect automatically</option>
          {STT_LANGUAGES.map(([tag, name]) => (
            <option key={tag} value={tag}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={s?.voiceAutoSend ?? true}
          onChange={(e) => update({ voiceAutoSend: e.target.checked })}
        />
        <span>
          Send what I say as soon as I let go
          <span className="block text-sm text-muted">
            Turn this off to check and edit the transcript in the message box first.
          </span>
        </span>
      </label>

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 text-base font-semibold">Hands-free</legend>
        <p className="m-0 text-sm text-muted">
          Turn on Hands-free next to the message box to talk without holding anything. Jarvis listens, sends what you
          say when you pause, and listens again after answering.
        </p>
        <label className="flex flex-col gap-1 sm:max-w-xs">
          <span className="font-semibold">Pause that ends what you say</span>
          <select
            className="input"
            value={s?.voiceSilenceMs ?? 900}
            onChange={(e) => update({ voiceSilenceMs: Number(e.target.value) })}
          >
            {SILENCE_CHOICES.map((ms) => (
              <option key={ms} value={ms}>
                {(ms / 1000).toFixed(1)} seconds{ms === 900 ? " (default)" : ""}
              </option>
            ))}
          </select>
        </label>
        {VAD_CHOICES.map(([value, label, help]) => (
          <label key={value} className="flex items-start gap-2">
            <input
              type="radio"
              name={`${id}-vad`}
              className="mt-1"
              value={value}
              checked={(s?.vadEngine ?? "auto") === value}
              aria-describedby={`${id}-vad-${value}`}
              onChange={() => update({ vadEngine: value })}
            />
            <span>
              {label}
              <span id={`${id}-vad-${value}`} className="block text-sm text-muted">
                {help}
              </span>
            </span>
          </label>
        ))}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={s?.bargeIn ?? false}
            aria-describedby={`${id}-barge-in`}
            onChange={(e) => update({ bargeIn: e.target.checked })}
          />
          <span>
            Interrupt Jarvis by speaking
            <span id={`${id}-barge-in`} className="block text-sm text-muted">
              While hands-free, start talking and Jarvis stops mid-sentence to listen; the reply keeps only what was
              said. Use headphones, or Jarvis may hear itself. When this is off, the microphone is closed while Jarvis
              speaks.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={s?.wakeWord ?? false}
            disabled={!wakeSupported}
            aria-describedby={`${id}-wake`}
            onChange={(e) => update({ wakeWord: e.target.checked })}
          />
          <span>
            Wait for “Hey Jarvis” before listening
            <span id={`${id}-wake`} className="block text-sm text-muted">
              {wakeSupported
                ? "Hands-free waits for the wake word, then chimes and listens. The wake word is recognised on this device: nothing is recorded or sent until it is heard."
                : "This browser can't run the wake word detector."}
            </span>
          </span>
        </label>
        {s?.wakeWord && wakeSupported ? (
          <div className="sm:max-w-xs">
            <Slider
              label="Wake word sensitivity"
              value={s.wakeSensitivity}
              min={0.1}
              max={0.9}
              step={0.1}
              format={(v) =>
                v < 0.35
                  ? `${v.toFixed(1)} (fewer false wakes)`
                  : v > 0.65
                    ? `${v.toFixed(1)} (wakes more easily)`
                    : `${v.toFixed(1)} (default)`
              }
              onCommit={(v) => update({ wakeSensitivity: Math.round(v * 10) / 10 })}
            />
          </div>
        ) : null}
      </fieldset>

      {s ? (
        <SpokenReplies
          settings={s}
          update={update}
          connections={serverConnections}
          pending={"ttsEngine" in draft || "ttsConnectionId" in draft}
        />
      ) : null}
    </div>
  );
}

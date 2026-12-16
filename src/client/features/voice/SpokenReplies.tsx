import { useEffect, useId, useMemo, useRef, useState } from "react";
import { PROVIDER_PRESETS, type ProviderKind } from "../../../shared/providers/presets";
import { clampSpeed, TTS_ENGINES, type TtsEngineId } from "../../../shared/speech/tts-engines";
import { AUTO_SPEAK, type Settings, type SettingsUpdate } from "../../../shared/validators/settings";
import { Link } from "../../lib/router";
import { pickTextToSpeech, type VoiceOption } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { voicePrefs } from "./prefs";

const AUTO_SPEAK_LABELS: Record<(typeof AUTO_SPEAK)[number], string> = {
  never: "Never (use Read aloud on a reply)",
  "after-voice": "When I asked by voice",
  always: "Always",
};

const SAMPLE = "Hello, I'm Jarvis. This is how I'll sound when I read my replies.";

/** A slider that shows its value while dragging and saves once, when let go. */
export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (v: number) => void;
  step?: number;
  format?: (v: number) => string;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? props.value;
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="flex flex-1 flex-col gap-1">
      <span className="font-semibold">
        {props.label}{" "}
        <span className="font-normal text-muted">{props.format ? props.format(shown) : `${shown.toFixed(2)}×`}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 0.05}
        value={shown}
        aria-describedby={props.describedBy}
        aria-valuetext={props.format ? props.format(shown) : undefined}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}

type ServerConnection = { id: string; kind: string; label: string };

/**
 * Spoken replies: when Jarvis reads replies aloud, the engine that speaks them (with its connection and
 * model), and the voice, speed and pitch. `pending` is true while an engine or connection change is still
 * being saved, because the server lists the voices of the saved engine.
 */
export function SpokenReplies({
  settings,
  update,
  connections,
  pending,
}: {
  settings: Settings;
  update: (next: SettingsUpdate) => void;
  connections: ServerConnection[];
  pending: boolean;
}) {
  const engines = useVoiceEngines();
  const engine = pickTextToSpeech(engines, voicePrefs(settings).ttsPrefer);
  const browserSupported = engines.textToSpeech.some((e) => e.id === "browser" && e.isSupported());
  const id = useId();
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const preview = useRef<AbortController | null>(null);

  const chosen: TtsEngineId = settings.ttsEngine;
  // What actually speaks: the browser engine falls back to Workers AI on the server where it's missing.
  const info = TTS_ENGINES[engine?.id === "browser" ? "browser" : chosen === "browser" ? "workers-ai" : chosen];
  const voicesKey = engine?.id === "server" ? `${chosen}|${settings.ttsConnectionId ?? ""}` : "browser";

  // biome-ignore lint/correctness/useExhaustiveDependencies: voicesKey is the trigger: the server's engine or connection changed
  useEffect(() => {
    if (!engine || pending) return;
    let live = true;
    setVoices([]);
    void engine.voices().then((v) => live && setVoices(v));
    return () => {
      live = false;
    };
  }, [engine, pending, voicesKey]);

  useEffect(() => () => preview.current?.abort(), []);

  const sorted = useMemo(
    () =>
      engine?.id === "browser"
        ? [...voices].sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
        : voices,
    [voices, engine],
  );

  if (!engine) {
    return (
      <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-1">
        <h2 id={`${id}-heading`} className="m-0 text-base font-semibold">
          Spoken replies
        </h2>
        <p className="m-0 text-muted">This browser can't play spoken replies.</p>
      </section>
    );
  }

  const chooseEngine = (next: TtsEngineId) => {
    const target = TTS_ENGINES[next];
    const conn = target.provider ? connections.find((c) => c.kind === target.provider) : undefined;
    // Voices belong to one engine, so the saved voice is cleared; the speed is kept within the new range.
    update({
      ttsEngine: next,
      ttsConnectionId: conn?.id ?? null,
      ttsModel: null,
      ttsVoice: null,
      ttsRate: clampSpeed(target, settings.ttsRate),
    });
  };

  const togglePreview = () => {
    if (preview.current) {
      preview.current.abort();
      return;
    }
    const controller = new AbortController();
    preview.current = controller;
    setPreviewing(true);
    void engine
      .speak(
        SAMPLE,
        {
          voice: settings.ttsVoice,
          rate: settings.ttsRate,
          pitch: settings.ttsPitch,
          lang: settings.sttLanguage ?? undefined,
        },
        controller.signal,
      )
      .catch(() => {})
      .finally(() => {
        preview.current = null;
        setPreviewing(false);
      });
  };

  const current = TTS_ENGINES[chosen];
  const providerConnections = current.provider ? connections.filter((c) => c.kind === current.provider) : [];
  const isBrowser = engine.id === "browser";
  // A fixed list always has a voice (the first is the default); fetched lists need one chosen.
  const voiceValue =
    settings.ttsVoice && sorted.some((v) => v.id === settings.ttsVoice)
      ? settings.ttsVoice
      : isBrowser || !info.voices
        ? ""
        : (sorted[0]?.id ?? "");

  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-4">
      <h2 id={`${id}-heading`} className="m-0 text-base font-semibold">
        Spoken replies
      </h2>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 font-semibold">Read replies aloud</legend>
        {AUTO_SPEAK.map((v) => (
          <label key={v} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-auto`}
              value={v}
              checked={settings.ttsAutoSpeak === v}
              onChange={() => update({ ttsAutoSpeak: v })}
            />
            {AUTO_SPEAK_LABELS[v]}
          </label>
        ))}
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 font-semibold">Voice engine</legend>
        {Object.values(TTS_ENGINES).map((e) => {
          const needsConnection = e.provider && !connections.some((c) => c.kind === e.provider);
          const unsupported = e.runs === "browser" && !browserSupported;
          return (
            <label key={e.id} className="flex items-start gap-2">
              <input
                type="radio"
                name={`${id}-engine`}
                className="mt-1"
                value={e.id}
                checked={chosen === e.id}
                disabled={Boolean(needsConnection)}
                aria-describedby={`${id}-${e.id}-help`}
                onChange={() => chooseEngine(e.id)}
              />
              <span>
                {e.label}
                <span id={`${id}-${e.id}-help`} className="block text-sm text-muted">
                  {e.description}
                  {unsupported ? " Not available in this browser, so Workers AI speaks instead." : ""}
                  {needsConnection ? (
                    <>
                      {" "}
                      Needs a connection to {PROVIDER_PRESETS[e.provider as ProviderKind].label}:{" "}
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
              <span className="font-semibold">Voice connection</span>
              <select
                className="input"
                value={settings.ttsConnectionId ?? ""}
                onChange={(e) => update({ ttsConnectionId: e.target.value || null, ttsVoice: null })}
              >
                {settings.ttsConnectionId ? null : <option value="">Choose a connection</option>}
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
              <span className="font-semibold">Voice model</span>
              <select
                className="input"
                value={
                  settings.ttsModel && current.models.includes(settings.ttsModel)
                    ? settings.ttsModel
                    : current.models[0]
                }
                onChange={(e) => update({ ttsModel: e.target.value })}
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

      <label className="flex flex-col gap-1 sm:max-w-md">
        <span className="font-semibold">Voice</span>
        <select className="input" value={voiceValue} onChange={(e) => update({ ttsVoice: e.target.value || null })}>
          {isBrowser ? <option value="">This browser's default voice</option> : null}
          {!isBrowser && !info.voices && !voiceValue ? (
            <option value="">{sorted.length ? "Choose a voice" : "Loading voices…"}</option>
          ) : null}
          {sorted.map((v) => (
            <option key={v.id} value={v.id}>
              {isBrowser
                ? `${v.name} (${v.lang})${v.local ? "" : ", online"}`
                : v.lang
                  ? `${v.name} (${v.lang})`
                  : v.name}
            </option>
          ))}
        </select>
      </label>
      {info.speed.min < info.speed.max || isBrowser ? (
        <div className="flex flex-col gap-4 sm:flex-row">
          {info.speed.min < info.speed.max ? (
            <Slider
              label="Speed"
              value={clampSpeed(info, settings.ttsRate)}
              min={info.speed.min}
              max={info.speed.max}
              onCommit={(v) => update({ ttsRate: v })}
            />
          ) : null}
          {isBrowser ? (
            <Slider label="Pitch" value={settings.ttsPitch} min={0} max={2} onCommit={(v) => update({ ttsPitch: v })} />
          ) : null}
        </div>
      ) : null}
      <div>
        <button type="button" className="btn-ghost" onClick={togglePreview}>
          {previewing ? "Stop preview" : "Preview voice"}
        </button>
      </div>
    </section>
  );
}

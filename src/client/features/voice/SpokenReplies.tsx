import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AUTO_SPEAK, type Settings, type SettingsUpdate } from "../../../shared/validators/settings";
import type { VoiceOption } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";

const AUTO_SPEAK_LABELS: Record<(typeof AUTO_SPEAK)[number], string> = {
  never: "Never (use Read aloud on a reply)",
  "after-voice": "When I asked by voice",
  always: "Always",
};

const SAMPLE = "Hello, I'm Jarvis. This is how I'll sound when I read my replies.";

/** A slider that shows its value while dragging and saves once, when let go. */
function Slider(props: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? props.value;
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="flex flex-1 flex-col gap-1">
      <span className="font-semibold">
        {props.label} <span className="font-normal text-muted">{shown.toFixed(2)}×</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={0.05}
        value={shown}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}

/** Spoken replies: when Jarvis reads replies aloud, and with which voice, speed and pitch. */
export function SpokenReplies({ settings, update }: { settings: Settings; update: (next: SettingsUpdate) => void }) {
  const engine = useVoiceEngines().textToSpeech.find((e) => e.isSupported()) ?? null;
  const id = useId();
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const preview = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    void engine?.voices().then((v) => live && setVoices(v));
    return () => {
      live = false;
      preview.current?.abort();
    };
  }, [engine]);

  const sorted = useMemo(
    () => [...voices].sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name)),
    [voices],
  );

  if (!engine) {
    return (
      <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-1">
        <h2 id={`${id}-heading`} className="m-0 text-base font-semibold">
          Spoken replies
        </h2>
        <p className="m-0 text-muted">This browser can't read replies aloud.</p>
      </section>
    );
  }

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
      <label className="flex flex-col gap-1 sm:max-w-md">
        <span className="font-semibold">Voice</span>
        <select
          className="input"
          value={settings.ttsVoice ?? ""}
          onChange={(e) => update({ ttsVoice: e.target.value || null })}
        >
          <option value="">This browser's default voice</option>
          {sorted.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.lang}){v.local ? "" : ", online"}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-4 sm:flex-row">
        <Slider label="Speed" value={settings.ttsRate} min={0.5} max={2} onCommit={(v) => update({ ttsRate: v })} />
        <Slider label="Pitch" value={settings.ttsPitch} min={0} max={2} onCommit={(v) => update({ ttsPitch: v })} />
      </div>
      <div>
        <button type="button" className="btn-ghost" onClick={togglePreview}>
          {previewing ? "Stop preview" : "Preview voice"}
        </button>
      </div>
    </section>
  );
}

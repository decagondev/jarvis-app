import { useId, useState } from "react";
import { PROVIDER_PRESETS, type ProviderKind } from "../../../shared/providers/presets";
import { STT_ENGINES, STT_LANGUAGES, type SttEngineId } from "../../../shared/speech/stt-engines";
import type { SettingsUpdate } from "../../../shared/validators/settings";
import { useToast } from "../../components/Toast";
import { Link } from "../../lib/router";
import { pickSpeechToText } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { useConnections } from "../providers/useConnections";
import { useSaveSettings, useSettings } from "../settings/useSettings";
import { voicePrefs } from "./prefs";

/**
 * Voice settings: the speech-to-text engine (with its connection and model), the language, and whether a
 * spoken message is sent as soon as you let go. Every change saves at once.
 */
export function VoiceSettings() {
  const engines = useVoiceEngines();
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

      <section aria-labelledby={`${id}-replies`} className="flex flex-col gap-1">
        <h2 id={`${id}-replies`} className="m-0 text-base font-semibold">
          Spoken replies
        </h2>
        <p className="m-0 text-muted">Jarvis doesn't speak its replies yet. Voices arrive with the next updates.</p>
      </section>
    </div>
  );
}

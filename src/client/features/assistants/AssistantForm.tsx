import { type FormEvent, useId, useState } from "react";
import { VOICE_STYLE_LABELS, VOICE_STYLES, type VoiceStyle } from "../../../shared/assistant/voice-style";
import { PROVIDER_PRESETS } from "../../../shared/providers/presets";
import { SPEAK_LIMIT_LABELS, SPEAK_LIMITS, type SpeakLimit } from "../../../shared/speech/speak-limit";
import { STT_ENGINE_IDS, STT_ENGINES, type SttEngineId } from "../../../shared/speech/stt-engines";
import { TTS_ENGINE_IDS, TTS_ENGINES, type TtsEngineId } from "../../../shared/speech/tts-engines";
import { TOOL_IDS, TOOL_LABELS } from "../../../shared/tools/ids";
import {
  type AssistantInput,
  type AssistantView,
  MAX_FALLBACKS,
  MAX_SYSTEM_PROMPT,
} from "../../../shared/validators/assistants";
import type { ConnectionView } from "../../../shared/validators/connections";
import { ModelPicker } from "../providers/ModelPicker";

export type AssistantFormValues = Required<AssistantInput>;

const INHERIT = "";
/** Speaking speeds an assistant can choose (S42). */
const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

export const blankAssistant = (): AssistantFormValues => ({
  name: "",
  systemPrompt: "",
  temperature: null,
  connectionId: null,
  modelId: null,
  sttEngine: null,
  sttConnectionId: null,
  ttsEngine: null,
  ttsConnectionId: null,
  ttsVoice: null,
  wakeWord: null,
  tools: null,
  memoryScope: "shared",
  voiceStyle: "conversational",
  speakLimit: "30s",
  speechRate: null,
  fallbacks: null,
});

export const valuesOf = (a: AssistantView): AssistantFormValues => ({
  name: a.name,
  systemPrompt: a.systemPrompt,
  temperature: a.temperature,
  connectionId: a.connectionId,
  modelId: a.modelId,
  sttEngine: a.sttEngine,
  sttConnectionId: a.sttConnectionId,
  ttsEngine: a.ttsEngine,
  ttsConnectionId: a.ttsConnectionId,
  ttsVoice: a.ttsVoice,
  wakeWord: a.wakeWord,
  tools: a.tools,
  memoryScope: a.memoryScope,
  voiceStyle: a.voiceStyle,
  speakLimit: a.speakLimit,
  speechRate: a.speechRate,
  fallbacks: a.fallbacks,
});

/** The first connection for an engine's provider, so choosing an engine just works. */
const connectionFor = (provider: string | undefined, connections: ConnectionView[]) =>
  provider ? (connections.find((c) => c.kind === provider && c.transport === "server")?.id ?? null) : null;

/**
 * An assistant's persona, model and voice (S22). Every choice but the name and instructions can be left on
 * "Use my settings", which follows Settings → Providers and Voice.
 */
export function AssistantForm(props: {
  id: string;
  initial: AssistantFormValues;
  connections: ConnectionView[];
  onSubmit: (values: AssistantFormValues) => void;
  serverError?: { field?: string; message: string };
  /** Plays a sample of the voice chosen here, before it's saved (S43). */
  onSample?: (values: AssistantFormValues) => void;
  sampling?: boolean;
}) {
  const [v, setV] = useState(props.initial);
  const [errors, setErrors] = useState<Partial<Record<keyof AssistantFormValues, string>>>({});
  const id = useId();
  const set = (patch: Partial<AssistantFormValues>) => setV((cur) => ({ ...cur, ...patch }));
  const serverChat = props.connections.filter(
    (c) => c.transport === "server" && PROVIDER_PRESETS[c.kind].capabilities.includes("chat"),
  );
  const errorFor = (field: keyof AssistantFormValues) =>
    errors[field] ?? (props.serverError?.field === field ? props.serverError.message : undefined);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!v.name.trim()) next.name = "Give the assistant a name";
    if (!v.systemPrompt.trim()) next.systemPrompt = "Describe how the assistant should behave";
    if (v.connectionId && !v.modelId) next.modelId = "Choose a model for this connection";
    if ((v.fallbacks ?? []).some((f) => f.connectionId && !f.model.trim())) {
      next.fallbacks = "Type a model for each fallback connection";
    }
    setErrors(next);
    const fallbacks = (v.fallbacks ?? [])
      .filter((f) => f.connectionId && f.model.trim())
      .map((f) => ({ connectionId: f.connectionId, model: f.model.trim() }));
    if (Object.keys(next).length === 0)
      props.onSubmit({
        ...v,
        name: v.name.trim(),
        systemPrompt: v.systemPrompt.trim(),
        fallbacks: fallbacks.length ? fallbacks : null,
      });
  };

  const tts = v.ttsEngine ? TTS_ENGINES[v.ttsEngine] : undefined;
  const fixedVoices = tts?.voices;
  const field = (name: keyof AssistantFormValues) => `${id}-${name}`;
  const described = (name: keyof AssistantFormValues) => (errorFor(name) ? `${field(name)}-error` : undefined);
  const errorText = (name: keyof AssistantFormValues) =>
    errorFor(name) ? (
      <p id={`${field(name)}-error`} className="m-0 text-sm text-danger">
        {errorFor(name)}
      </p>
    ) : null;
  const unattached = props.serverError && !props.serverError.field;

  return (
    <div className="flex flex-col gap-4">
      {/* The dialog's Save submits this form; the fields sit outside it because the model picker has its own. */}
      <form id={props.id} noValidate onSubmit={submit} aria-label="Assistant" hidden />
      {unattached && (
        <p role="alert" className="m-0 text-sm text-danger">
          {props.serverError?.message}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={field("name")} className="text-sm font-medium">
          Name
        </label>
        <input
          id={field("name")}
          className="input"
          value={v.name}
          maxLength={60}
          onChange={(e) => set({ name: e.target.value })}
          aria-invalid={errorFor("name") ? true : undefined}
          aria-describedby={described("name")}
        />
        {errorText("name")}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("systemPrompt")} className="text-sm font-medium">
          Instructions
        </label>
        <textarea
          id={field("systemPrompt")}
          className="input min-h-28"
          value={v.systemPrompt}
          maxLength={MAX_SYSTEM_PROMPT}
          onChange={(e) => set({ systemPrompt: e.target.value })}
          aria-invalid={errorFor("systemPrompt") ? true : undefined}
          aria-describedby={[`${field("systemPrompt")}-hint`, described("systemPrompt")].filter(Boolean).join(" ")}
        />
        <p id={`${field("systemPrompt")}-hint`} className="m-0 text-sm text-muted">
          The system prompt: who the assistant is and how it should answer.
        </p>
        {errorText("systemPrompt")}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("temperature")} className="text-sm font-medium">
          Temperature
        </label>
        <select
          id={field("temperature")}
          className="input"
          value={v.temperature === null ? INHERIT : String(v.temperature)}
          onChange={(e) => set({ temperature: e.target.value === INHERIT ? null : Number(e.target.value) })}
        >
          <option value={INHERIT}>The model's default</option>
          {[0, 0.2, 0.4, 0.7, 1, 1.3, 1.6, 2].map((t) => (
            <option key={t} value={String(t)}>
              {t} {t === 0 ? "(focused)" : t >= 1.3 ? "(creative)" : ""}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">Model</legend>
        <label htmlFor={field("connectionId")} className="sr-only">
          Model connection
        </label>
        <select
          id={field("connectionId")}
          className="input"
          value={v.connectionId ?? INHERIT}
          onChange={(e) => set({ connectionId: e.target.value || null, modelId: null })}
        >
          <option value={INHERIT}>Use my default model</option>
          {props.connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({PROVIDER_PRESETS[c.kind]?.label ?? c.kind})
            </option>
          ))}
        </select>
        {v.connectionId && (
          <ModelPicker
            key={v.connectionId}
            connectionId={v.connectionId}
            value={v.modelId}
            onChange={(modelId) => set({ modelId })}
          />
        )}
        {errorText("modelId")}
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("sttEngine")} className="text-sm font-medium">
          Speech to text
        </label>
        <select
          id={field("sttEngine")}
          className="input"
          value={v.sttEngine ?? INHERIT}
          onChange={(e) => {
            const engine = (e.target.value || null) as SttEngineId | null;
            set({
              sttEngine: engine,
              sttConnectionId: engine ? connectionFor(STT_ENGINES[engine].provider, props.connections) : null,
            });
          }}
          aria-describedby={described("sttEngine")}
        >
          <option value={INHERIT}>Use my Voice settings</option>
          {STT_ENGINE_IDS.map((e) => (
            <option key={e} value={e}>
              {STT_ENGINES[e].label}
            </option>
          ))}
        </select>
        {errorText("sttEngine")}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("ttsEngine")} className="text-sm font-medium">
          Voice engine
        </label>
        <select
          id={field("ttsEngine")}
          className="input"
          value={v.ttsEngine ?? INHERIT}
          onChange={(e) => {
            const engine = (e.target.value || null) as TtsEngineId | null;
            // Voices belong to one engine, so the voice is cleared with it.
            set({
              ttsEngine: engine,
              ttsConnectionId: engine ? connectionFor(TTS_ENGINES[engine].provider, props.connections) : null,
              ttsVoice: null,
            });
          }}
          aria-describedby={described("ttsEngine")}
        >
          <option value={INHERIT}>Use my Voice settings</option>
          {TTS_ENGINE_IDS.map((e) => (
            <option key={e} value={e}>
              {TTS_ENGINES[e].label}
            </option>
          ))}
        </select>
        {errorText("ttsEngine")}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("ttsVoice")} className="text-sm font-medium">
          Voice
        </label>
        {fixedVoices ? (
          <select
            id={field("ttsVoice")}
            className="input"
            value={v.ttsVoice ?? INHERIT}
            onChange={(e) => set({ ttsVoice: e.target.value || null })}
          >
            <option value={INHERIT}>The engine's default voice</option>
            {fixedVoices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name}
                {voice.accent ? ` (${voice.accent})` : ""}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={field("ttsVoice")}
            className="input"
            value={v.ttsVoice ?? ""}
            maxLength={300}
            placeholder={v.ttsEngine ? "The engine's default voice" : "Use my Voice settings"}
            onChange={(e) => set({ ttsVoice: e.target.value.trim() ? e.target.value : null })}
            aria-describedby={`${field("ttsVoice")}-hint`}
          />
        )}
        {!fixedVoices && (
          <p id={`${field("ttsVoice")}-hint`} className="m-0 text-sm text-muted">
            {v.ttsEngine === "browser"
              ? "A voice name from this browser, such as one listed in Voice settings."
              : "A voice id from the provider. Leave it empty for the default."}
          </p>
        )}
        {props.onSample && (
          <button
            type="button"
            className="btn-ghost self-start"
            aria-pressed={props.sampling ?? false}
            onClick={() => props.onSample?.(v)}
          >
            {props.sampling ? "Stop sample" : "Hear this voice"}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("voiceStyle")} className="text-sm font-medium">
          Voice style
        </label>
        <select
          id={field("voiceStyle")}
          className="input"
          value={v.voiceStyle}
          onChange={(e) => set({ voiceStyle: e.target.value as VoiceStyle })}
          aria-describedby={`${field("voiceStyle")}-hint`}
        >
          {VOICE_STYLES.map((style) => (
            <option key={style} value={style}>
              {VOICE_STYLE_LABELS[style]}
            </option>
          ))}
        </select>
        <p id={`${field("voiceStyle")}-hint`} className="m-0 text-sm text-muted">
          How replies that will be read aloud are written. Conversational and Brief ask for short spoken sentences that
          describe code and tables instead of reading them out; Off leaves the instructions as they are.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("speakLimit")} className="text-sm font-medium">
          Speak on its own
        </label>
        <select
          id={field("speakLimit")}
          className="input"
          value={v.speakLimit}
          onChange={(e) => set({ speakLimit: e.target.value as SpeakLimit })}
          aria-describedby={`${field("speakLimit")}-hint`}
        >
          {SPEAK_LIMITS.map((limit) => (
            <option key={limit} value={limit}>
              {SPEAK_LIMIT_LABELS[limit]}
            </option>
          ))}
        </select>
        <p id={`${field("speakLimit")}-hint`} className="m-0 text-sm text-muted">
          How much of a long reply is read aloud before Jarvis says the rest is on screen. Say "keep going" to hear
          more. Read aloud always reads everything.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("speechRate")} className="text-sm font-medium">
          Speaking speed
        </label>
        <select
          id={field("speechRate")}
          className="input"
          value={v.speechRate === null ? INHERIT : String(v.speechRate)}
          onChange={(e) => set({ speechRate: e.target.value ? Number(e.target.value) : null })}
        >
          <option value={INHERIT}>Use my Voice settings</option>
          {SPEEDS.map((speed) => (
            <option key={speed} value={String(speed)}>
              {speed}x
            </option>
          ))}
        </select>
      </div>

      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">Tools</legend>
        {TOOL_IDS.map((tool) => {
          const on = v.tools === null || v.tools.includes(tool);
          return (
            <label key={tool} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={on}
                onChange={() => {
                  const current = v.tools ?? [...TOOL_IDS];
                  const next = on ? current.filter((t) => t !== tool) : [...current, tool];
                  // Every tool ticked is stored as "all", so tools added later are included too.
                  set({ tools: next.length === TOOL_IDS.length ? null : TOOL_IDS.filter((t) => next.includes(t)) });
                }}
              />
              <span>
                {TOOL_LABELS[tool].label}
                <span className="block text-muted">{TOOL_LABELS[tool].description}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("memoryScope")} className="text-sm font-medium">
          Memory
        </label>
        <select
          id={field("memoryScope")}
          className="input"
          value={v.memoryScope}
          onChange={(e) => set({ memoryScope: e.target.value === "own" ? "own" : "shared" })}
          aria-describedby={`${field("memoryScope")}-hint`}
        >
          <option value="shared">Shared with your other assistants</option>
          <option value="own">Its own, kept apart</option>
        </select>
        <p id={`${field("memoryScope")}-hint`} className="m-0 text-sm text-muted">
          What it remembers about you, and what it can recall. Its own memories are deleted with it.
        </p>
      </div>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-describedby={`${field("fallbacks")}-hint`}>
        <legend className="mb-1 text-sm font-medium">Fallback models</legend>
        <p id={`${field("fallbacks")}-hint`} className="m-0 text-sm text-muted">
          If its model is rate limited, down or unreachable before it starts answering, Jarvis tries these in order.
          Only connections that run on the server can be fallbacks.
        </p>
        {Array.from({ length: MAX_FALLBACKS }, (_, i) => {
          const row = v.fallbacks?.[i] ?? { connectionId: "", model: "" };
          const update = (patch: Partial<typeof row>) => {
            const rows = Array.from(
              { length: MAX_FALLBACKS },
              (_, j) => v.fallbacks?.[j] ?? { connectionId: "", model: "" },
            );
            rows[i] = { ...row, ...patch };
            set({ fallbacks: rows });
          };
          const n = i + 1;
          return (
            <div key={n} className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-40 flex-1 flex-col gap-1">
                <label htmlFor={`${field("fallbacks")}-${n}-connection`} className="text-sm">
                  Fallback {n} connection
                </label>
                <select
                  id={`${field("fallbacks")}-${n}-connection`}
                  className="input"
                  value={row.connectionId}
                  onChange={(e) => update({ connectionId: e.target.value })}
                >
                  <option value="">None</option>
                  {serverChat.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({PROVIDER_PRESETS[c.kind].label})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex min-w-40 flex-1 flex-col gap-1">
                <label htmlFor={`${field("fallbacks")}-${n}-model`} className="text-sm">
                  Fallback {n} model
                </label>
                <input
                  id={`${field("fallbacks")}-${n}-model`}
                  className="input"
                  value={row.model}
                  disabled={!row.connectionId}
                  placeholder="Model id"
                  onChange={(e) => update({ model: e.target.value })}
                />
              </div>
            </div>
          );
        })}
        {errorFor("fallbacks") && (
          <p role="alert" className="m-0 text-sm text-danger">
            {errorFor("fallbacks")}
          </p>
        )}
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={field("wakeWord")} className="text-sm font-medium">
          "Hey Jarvis" wake word
        </label>
        <select
          id={field("wakeWord")}
          className="input"
          value={v.wakeWord === null ? INHERIT : v.wakeWord ? "on" : "off"}
          onChange={(e) => set({ wakeWord: e.target.value === INHERIT ? null : e.target.value === "on" })}
        >
          <option value={INHERIT}>Use my Voice settings</option>
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </div>
    </div>
  );
}

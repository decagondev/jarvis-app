import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { applyAssistant } from "../../../shared/assistant/overlay";
import { TTS_ENGINES } from "../../../shared/speech/tts-engines";
import { TOOL_IDS } from "../../../shared/tools/ids";
import type { AssistantView } from "../../../shared/validators/assistants";
import type { ConnectionView } from "../../../shared/validators/connections";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";
import { Dialog } from "../../components/Dialog";
import { useToast } from "../../components/Toast";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { ApiError, useConnections } from "../providers/useConnections";
import { useSettings } from "../settings/useSettings";
import { AssistantForm, type AssistantFormValues, blankAssistant, valuesOf } from "./AssistantForm";
import { downloadAssistant, useAssistantMutations, useAssistants, useSwitchAssistant } from "./useAssistants";

const SAMPLE = "Hello. This is how I sound.";
const FORM_SAMPLE = "\u0000form";
const MAX_IMPORT_BYTES = 64 * 1024;

type Editing = { mode: "create" } | { mode: "edit"; assistant: AssistantView } | null;

/** One line on what an assistant overrides, so the list can be read at a glance. */
export function describeAssistant(a: AssistantView, connections: ConnectionView[]) {
  const conn = connections.find((c) => c.id === a.connectionId);
  const parts = [
    a.modelId ? `${a.modelId}${conn ? ` on ${conn.label}` : ""}` : "Default model",
    a.ttsEngine
      ? `${TTS_ENGINES[a.ttsEngine].label}${a.ttsVoice ? `, ${a.ttsVoice}` : ""}`
      : a.ttsVoice
        ? a.ttsVoice
        : "Voice settings' voice",
  ];
  if (a.temperature !== null) parts.push(`temperature ${a.temperature}`);
  if (a.wakeWord !== null) parts.push(a.wakeWord ? "wake word on" : "wake word off");
  if (a.tools !== null) parts.push(a.tools.length ? `${a.tools.length} of ${TOOL_IDS.length} tools` : "no tools");
  return parts.join(" · ");
}

/**
 * Speaks a sample: an assistant's saved voice, or a voice chosen in the form before saving (S43). The browser's
 * voices play here; a server engine goes through /api/tts, so samples count in usage.
 */
function usePreview() {
  const engines = useVoiceEngines();
  const [playing, setPlaying] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  const play = (key: string, s: Settings, body: Record<string, unknown>) => {
    const wasPlaying = playing === key;
    current.current?.abort();
    if (wasPlaying) return;
    const ac = new AbortController();
    current.current = ac;
    setPlaying(key);
    const done = () => {
      if (current.current === ac) current.current = null;
      setPlaying((p) => (p === key && !current.current ? null : p));
    };
    const run = async () => {
      if (s.ttsEngine === "browser") {
        const browser = engines.textToSpeech.find((e) => e.id === "browser");
        await browser?.speak(SAMPLE, { voice: s.ttsVoice, rate: s.ttsRate, pitch: s.ttsPitch }, ac.signal);
        return;
      }
      const res = await fetch("/api/tts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: SAMPLE, ...body }),
        signal: ac.signal,
      });
      if (!res.ok) throw new Error("preview");
      const url = URL.createObjectURL(await res.blob());
      const audio = new Audio(url);
      await new Promise<void>((resolve) => {
        audio.onended = () => resolve();
        audio.onerror = () => resolve();
        ac.signal.addEventListener("abort", () => {
          audio.pause();
          resolve();
        });
        void audio.play().catch(() => resolve());
      });
      URL.revokeObjectURL(url);
    };
    return run().finally(done);
  };
  const toggle = (a: AssistantView, settings: Settings) =>
    play(a.id, applyAssistant(settings, a), { assistantId: a.id });
  /** The form's unsaved voice on top of the user's settings; an engine left on "my settings" samples those. */
  const sample = (values: AssistantFormValues, settings: Settings) => {
    const s = applyAssistant(settings, { ...values, wakeWord: null });
    return play(FORM_SAMPLE, s, {
      engine: s.ttsEngine,
      ...(s.ttsConnectionId ? { connectionId: s.ttsConnectionId } : {}),
      ...(s.ttsVoice ? { voice: s.ttsVoice } : {}),
    });
  };
  return { playing, toggle, sample };
}

/** Settings → Assistants (S22): named personas with their own model and voice, switched from the stage. */
export function AssistantsSettings() {
  const list = useAssistants();
  const connections = useConnections();
  const settings = useSettings();
  const m = useAssistantMutations();
  const switchTo = useSwitchAssistant();
  const toast = useToast();
  const preview = usePreview();
  const fileInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<AssistantView | null>(null);
  const [formError, setFormError] = useState<{ field?: string; message: string }>();
  const conns = connections.data ?? [];
  const base = { ...DEFAULT_SETTINGS, ...settings.data };

  const close = () => {
    setEditing(null);
    setFormError(undefined);
  };

  const onSubmit = (values: AssistantFormValues) => {
    const onError = (e: Error) =>
      setFormError({ field: e instanceof ApiError ? e.field : undefined, message: e.message });
    if (editing?.mode === "edit") {
      m.update.mutate(
        { id: editing.assistant.id, patch: values },
        {
          onError,
          onSuccess: (a) => {
            close();
            toast.show(`${a.name} saved.`, "success");
          },
        },
      );
    } else {
      m.create.mutate(values, {
        onError,
        onSuccess: (a) => {
          close();
          toast.show(`${a.name} created.`, "success");
        },
      });
    }
  };

  const onImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast.show("That file is too big to be an assistant.", "error");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast.show("That file isn't an assistant export.", "error");
      return;
    }
    m.import.mutate(parsed, {
      onSuccess: ({ assistant, unmatched }) =>
        toast.show(
          unmatched.length
            ? `${assistant.name} imported. No matching connection for: ${unmatched.join(", ")}; those use your settings.`
            : `${assistant.name} imported.`,
          "success",
        ),
      onError: () => toast.show("That file isn't an assistant export Jarvis can read.", "error"),
    });
  };

  const assistants = list.data?.assistants ?? [];

  return (
    <section aria-labelledby="assistants-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="assistants-heading" className="m-0 text-base font-semibold">
          Assistants
        </h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-label="Import an assistant file"
            onChange={(e) => void onImport(e)}
          />
          <button type="button" className="btn" onClick={() => setEditing({ mode: "create" })}>
            New assistant
          </button>
        </div>
      </div>
      <p className="m-0 text-sm text-muted">
        Each assistant has its own instructions and can use its own model and voice. Switch between them from the main
        screen. Anything left on "Use my settings" follows Providers and Voice.
      </p>

      {list.isPending && <p className="m-0 text-muted">Loading assistants…</p>}
      {list.isError && (
        <p role="alert" className="m-0 text-danger">
          {list.error.message}
        </p>
      )}

      {assistants.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {assistants.map((a) => {
            const active = a.id === list.data?.activeId;
            return (
              <li key={a.id} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="m-0 text-base font-semibold">
                    {a.name}
                    {active && (
                      <span className="ml-2 rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-normal">Active</span>
                    )}
                  </h3>
                  <span className="text-sm text-muted">{describeAssistant(a, conns)}</span>
                </div>
                <p className="m-0 line-clamp-2 text-sm text-muted">{a.systemPrompt}</p>
                <div className="flex flex-wrap gap-2">
                  {!active && (
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-label={`Use ${a.name}`}
                      onClick={() =>
                        switchTo(a.id, { onError: () => toast.show("Couldn't switch. Try again.", "error") })
                      }
                    >
                      Use
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Edit ${a.name}`}
                    onClick={() => setEditing({ mode: "edit", assistant: a })}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`${preview.playing === a.id ? "Stop preview of" : "Preview voice of"} ${a.name}`}
                    aria-pressed={preview.playing === a.id}
                    onClick={() =>
                      void preview.toggle(a, base)?.catch(() => toast.show(`${a.name}'s voice couldn't play.`, "error"))
                    }
                  >
                    {preview.playing === a.id ? "Stop" : "Preview voice"}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Export ${a.name}`}
                    onClick={() => void downloadAssistant(a).catch((e: Error) => toast.show(e.message, "error"))}
                  >
                    Export
                  </button>
                  {assistants.length > 1 && (
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-label={`Delete ${a.name}`}
                      onClick={() => setDeleting(a)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {conns.length === 0 && connections.isSuccess && (
        <p className="m-0 text-sm text-muted">
          Add a provider connection in Providers to give an assistant its own model.
        </p>
      )}

      <Dialog
        open={editing !== null}
        title={editing?.mode === "edit" ? `Edit ${editing.assistant.name}` : "New assistant"}
        onClose={close}
        footer={
          <button
            type="submit"
            form="assistant-form"
            className="btn"
            disabled={m.create.isPending || m.update.isPending}
          >
            Save
          </button>
        }
      >
        {editing && (
          <AssistantForm
            key={editing.mode === "edit" ? editing.assistant.id : "new"}
            id="assistant-form"
            initial={editing.mode === "edit" ? valuesOf(editing.assistant) : blankAssistant()}
            connections={conns}
            sampling={preview.playing === FORM_SAMPLE}
            onSample={(values) =>
              void preview.sample(values, base)?.catch(() => toast.show("That voice couldn't play.", "error"))
            }
            onSubmit={onSubmit}
            serverError={formError}
          />
        )}
      </Dialog>

      <Dialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? "assistant"}?`}
        onClose={() => setDeleting(null)}
        footer={
          <button
            type="button"
            className="btn"
            disabled={m.remove.isPending}
            onClick={() => {
              if (!deleting) return;
              const target = deleting;
              m.remove.mutate(target.id, {
                onSuccess: () => {
                  setDeleting(null);
                  toast.show(`${target.name} deleted.`, "success");
                },
                onError: (e) => toast.show(e.message, "error"),
              });
            }}
          >
            Delete
          </button>
        }
      >
        <p className="m-0">Conversations with {deleting?.name} stay; new replies in them use your active assistant.</p>
      </Dialog>
    </section>
  );
}

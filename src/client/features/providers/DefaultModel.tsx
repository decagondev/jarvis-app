import { useId, useState } from "react";
import { PROVIDER_PRESETS } from "../../../shared/providers/presets";
import type { ConnectionView } from "../../../shared/validators/connections";
import { useToast } from "../../components/Toast";
import { useSaveSettings, useSettings } from "../settings/useSettings";
import { ModelPicker } from "./ModelPicker";

/** The connection and model new conversations use. Saved to the account as soon as it is picked. */
export function DefaultModel({ connections }: { connections: ConnectionView[] }) {
  const settings = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const selectId = useId();
  const chat = connections.filter((c) => PROVIDER_PRESETS[c.kind]?.capabilities.includes("chat"));
  // The choice being saved shows at once; the settings cache catches up a tick later (BUG-015, as BUG-011).
  const [pending, setPending] = useState<{ connectionId: string | null; modelId: string | null } | null>(null);
  const connectionId = pending ? pending.connectionId : (settings.data?.defaultConnectionId ?? null);
  const modelId = pending ? pending.modelId : (settings.data?.defaultModelId ?? null);
  const current = chat.find((c) => c.id === connectionId);

  const choose = (next: { connectionId: string | null; modelId: string | null }) => {
    setPending(next);
    save.mutate(
      { defaultConnectionId: next.connectionId, defaultModelId: next.modelId },
      {
        onError: () => toast.show("Your default model could not be saved. Try again.", "error"),
        onSettled: () => setPending(null),
      },
    );
  };

  return (
    <section aria-labelledby="default-model-heading" className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <h2 id="default-model-heading" className="m-0 text-base font-semibold">
        Default model
      </h2>
      <p className="m-0 text-sm text-muted" aria-live="polite">
        {current && modelId ? `New conversations use ${modelId} on ${current.label}.` : "No default model chosen yet."}
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={selectId} className="text-sm font-medium">
          Connection
        </label>
        <select
          id={selectId}
          className="input"
          value={current?.id ?? ""}
          onChange={(e) => choose({ connectionId: e.target.value || null, modelId: null })}
        >
          <option value="">Choose a connection</option>
          {chat.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({PROVIDER_PRESETS[c.kind].label})
            </option>
          ))}
        </select>
      </div>
      {current && (
        <ModelPicker
          key={current.id}
          connectionId={current.id}
          value={modelId}
          onChange={(id) => choose({ connectionId: current.id, modelId: id })}
        />
      )}
    </section>
  );
}

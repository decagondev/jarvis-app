import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyAssistant } from "../../../shared/assistant/overlay";
import type { AssistantInput, AssistantUpdate, AssistantView } from "../../../shared/validators/assistants";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";
import { ApiError } from "../providers/useConnections";
import { SETTINGS_KEY, useSaveSettings, useSettings } from "../settings/useSettings";

export const ASSISTANTS_KEY = ["assistants"] as const;

export type AssistantList = { assistants: AssistantView[]; activeId: string };

async function failure(res: Response, action: string): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; field?: string; message?: string };
  if (body.message && (body.error === "invalid_input" || body.error === "last_assistant")) {
    throw new ApiError(body.message, body.field);
  }
  throw new ApiError(`${action} failed (${res.status}).`);
}

const send = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** The user's assistants and which one is active (S22). */
export const assistantsQuery = queryOptions({
  queryKey: ASSISTANTS_KEY,
  queryFn: async (): Promise<AssistantList> => {
    const res = await send("/api/assistants", "GET");
    if (!res.ok) return failure(res, "Loading assistants");
    return res.json();
  },
});

export function useAssistants() {
  return useQuery(assistantsQuery);
}

/** The active assistant, if the list has loaded. */
export function useActiveAssistant(): AssistantView | undefined {
  const list = useAssistants().data;
  return list?.assistants.find((a) => a.id === list.activeId);
}

/**
 * The settings a turn really runs with: the active assistant on top of the user's own (S22). The same overlay the
 * server applies, so the voice controls and browser-direct chat agree with the Worker.
 */
export function useEffectiveSettings(): Settings | undefined {
  const settings = useSettings().data;
  const list = useAssistants().data;
  return settings && settingsWith(settings, list);
}

/** The settings with one assistant on top: `assistantId` if it is in the list, else the active one. */
export function settingsWith(settings: Settings, list: AssistantList | undefined, assistantId?: string | null) {
  const chosen =
    list?.assistants.find((a) => a.id === assistantId) ?? list?.assistants.find((a) => a.id === list.activeId);
  return applyAssistant({ ...DEFAULT_SETTINGS, ...settings }, chosen);
}

export function useAssistantMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ASSISTANTS_KEY });
  return {
    create: useMutation({
      mutationFn: async (input: AssistantInput): Promise<AssistantView> => {
        const res = await send("/api/assistants", "POST", input);
        if (!res.ok) return failure(res, "Saving the assistant");
        return res.json();
      },
      onSettled: refresh,
    }),
    update: useMutation({
      mutationFn: async ({ id, patch }: { id: string; patch: AssistantUpdate }): Promise<AssistantView> => {
        const res = await send(`/api/assistants/${encodeURIComponent(id)}`, "PATCH", patch);
        if (!res.ok) return failure(res, "Saving the assistant");
        return res.json();
      },
      onSettled: refresh,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const res = await send(`/api/assistants/${encodeURIComponent(id)}`, "DELETE");
        if (!res.ok) return failure(res, "Deleting the assistant");
      },
      // Deleting the active assistant falls back to another on the server; settings follow.
      onSettled: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: SETTINGS_KEY })]),
    }),
    import: useMutation({
      mutationFn: async (file: unknown): Promise<{ assistant: AssistantView; unmatched: string[] }> => {
        const res = await send("/api/assistants/import", "POST", file);
        if (!res.ok) return failure(res, "Importing the assistant");
        return res.json();
      },
      onSettled: refresh,
    }),
  };
}

/** Fetches an assistant's export and hands it to the browser as a download. */
export async function downloadAssistant(a: Pick<AssistantView, "id" | "name">) {
  const res = await send(`/api/assistants/${encodeURIComponent(a.id)}/export`, "GET");
  if (!res.ok) return failure(res, "Exporting the assistant");
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "assistant.jarvis.json";
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Makes an assistant the active one: saved in settings, shown at once. */
export function useSwitchAssistant() {
  const qc = useQueryClient();
  const save = useSaveSettings();
  return (id: string, opts?: { onError?: () => void }) => {
    const previous = qc.getQueryData<AssistantList>(ASSISTANTS_KEY);
    if (previous) qc.setQueryData(ASSISTANTS_KEY, { ...previous, activeId: id });
    save.mutate(
      { assistantId: id },
      {
        onError: () => {
          if (previous) qc.setQueryData(ASSISTANTS_KEY, previous);
          opts?.onError?.();
        },
        onSettled: () => qc.invalidateQueries({ queryKey: ASSISTANTS_KEY }),
      },
    );
  };
}

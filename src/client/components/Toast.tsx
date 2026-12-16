import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";

type Tone = "info" | "success" | "error";
type ToastItem = { id: number; message: string; tone: Tone };
type ToastApi = { show: (message: string, tone?: Tone) => void };

const ToastContext = createContext<ToastApi | null>(null);

/** Non-blocking notifications in a polite live region; errors stay until dismissed. */
export function ToastProvider({ children, timeoutMs = 4000 }: { children: ReactNode; timeoutMs?: number }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (message: string, tone: Tone = "info") => {
      const id = nextId.current++;
      setItems((all) => [...all, { id, message, tone }]);
      if (tone !== "error") setTimeout(() => dismiss(id), timeoutMs);
    },
    [dismiss, timeoutMs],
  );
  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section aria-label="Notifications" className="fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          {items.map((t) => (
            <div
              key={t.id}
              className={`flex items-start gap-3 rounded-md border bg-surface p-3 text-sm shadow-jv ${
                t.tone === "error" ? "border-danger" : t.tone === "success" ? "border-success" : "border-line"
              }`}
            >
              <p className="m-0 flex-1">{t.message}</p>
              <button type="button" className="btn-ghost px-2 py-0.5" onClick={() => dismiss(t.id)}>
                Dismiss
              </button>
            </div>
          ))}
        </div>
      </section>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

/** The toast API when a ToastProvider is mounted, otherwise null (for components also used without one). */
export function useOptionalToast(): ToastApi | null {
  return useContext(ToastContext);
}

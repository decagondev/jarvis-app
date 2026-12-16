import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ToolRun } from "../../../shared/ports/tools";
import { formatDuration, MAX_TIMER_SECONDS } from "../../../shared/tools/timer";
import { useOptionalToast } from "../../components/Toast";
import { playEarcon } from "../../voice/earcon";

export type Timer = { id: string; label: string | null; endsAt: number; seconds: number };

type TimersApi = {
  timers: Timer[];
  /** Carries out a client tool from a reply (S23). Returns false for anything that isn't a valid timer. */
  run(run: ToolRun): boolean;
  cancel(id: string): void;
};

const TimersContext = createContext<TimersApi | null>(null);

/** Timers set by Jarvis on this device (S23). They chime, show a notice and are announced when they end. */
export function TimersProvider({
  children,
  now = Date.now,
  chime = () => playEarcon(),
}: {
  children: ReactNode;
  now?: () => number;
  chime?: () => void;
}) {
  const [timers, setTimers] = useState<Timer[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const handles = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const toast = useOptionalToast();

  useEffect(() => {
    const all = handles.current;
    return () => {
      for (const h of all.values()) clearTimeout(h);
      all.clear();
    };
  }, []);

  const finish = useCallback(
    (t: Timer) => {
      handles.current.delete(t.id);
      setTimers((list) => list.filter((x) => x.id !== t.id));
      const text = `${t.label ? `${t.label} timer` : "Timer"} done (${formatDuration(t.seconds)}).`;
      chime();
      setAnnouncement(text);
      toast?.show(text, "success");
    },
    [chime, toast],
  );

  const run = useCallback(
    (r: ToolRun) => {
      if (r.name !== "set_timer" || !r.ok || !r.args) return false;
      const seconds = Number(r.args.seconds);
      if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_TIMER_SECONDS) return false;
      if (handles.current.has(r.id)) return true; // the same call reported twice
      const label = typeof r.args.label === "string" && r.args.label.trim() ? r.args.label.trim().slice(0, 60) : null;
      const timer: Timer = { id: r.id, label, seconds, endsAt: now() + seconds * 1000 };
      handles.current.set(
        r.id,
        setTimeout(() => finish(timer), seconds * 1000),
      );
      setTimers((list) => [...list, timer]);
      return true;
    },
    [finish, now],
  );

  const cancel = useCallback((id: string) => {
    const h = handles.current.get(id);
    if (h) clearTimeout(h);
    handles.current.delete(id);
    setTimers((list) => list.filter((t) => t.id !== id));
  }, []);

  const api = useMemo(() => ({ timers, run, cancel }), [timers, run, cancel]);
  return (
    <TimersContext.Provider value={api}>
      {children}
      <p className="sr-only" role="status" aria-live="assertive">
        {announcement}
      </p>
    </TimersContext.Provider>
  );
}

/** The timers, when a provider is mounted (most tests have none). */
export const useTimers = () => useContext(TimersContext);

const remaining = (t: Timer, at: number) => Math.max(0, Math.ceil((t.endsAt - at) / 1000));
const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

/** The running timers, each with its countdown and a Cancel button. Nothing shows while none are running. */
export function TimerList({ now = Date.now }: { now?: () => number }) {
  const api = useTimers();
  const [at, setAt] = useState(now);
  const running = api?.timers.length ?? 0;
  useEffect(() => {
    if (!running) return;
    setAt(now()); // a new timer counts from now, not from the last tick (BUG-028)
    const id = setInterval(() => setAt(now()), 1000);
    return () => clearInterval(id);
  }, [running, now]);
  if (!api || running === 0) return null;
  return (
    <section aria-label="Timers" className="mx-auto w-full max-w-3xl px-4 pt-2 sm:px-6">
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {api.timers.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1 text-sm">
            <span>
              {t.label ?? "Timer"} {/* Read as a whole by screen readers, not every second. */}
              <span className="font-semibold tabular-nums" aria-hidden="true">
                {clock(remaining(t, at))}
              </span>
              <span className="sr-only">{`ends at ${new Date(t.endsAt).toLocaleTimeString()}`}</span>
            </span>
            <button
              type="button"
              className="btn-ghost px-2 py-0.5"
              aria-label={`Cancel ${t.label ? `the ${t.label} timer` : "the timer"}`}
              onClick={() => api.cancel(t.id)}
            >
              Cancel
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

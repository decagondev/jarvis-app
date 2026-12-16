import { type KeyboardEvent, type PointerEvent, useCallback, useEffect } from "react";
import { VOICE_ERROR_MESSAGES } from "../../voice/ports";
import type { usePushToTalk } from "./usePushToTalk";
import { VoiceOrb } from "./VoiceOrb";

export type PushToTalk = ReturnType<typeof usePushToTalk>;

/** Space starts talking unless the user is typing or on another control that Space would operate. */
const SPACE_BELONGS_TO = "input, textarea, select, button, a, [contenteditable], [role]";
const spaceIsFree = (target: EventTarget | null) => !(target instanceof Element && target.closest(SPACE_BELONGS_TO));

/**
 * Hold to talk: pointer down, Space or Enter on the button, or Space anywhere that isn't a control.
 * Escape cancels. Described by the VoiceStatus line (`statusId`).
 */
export function MicButton({ ptt, disabled, statusId }: { ptt: PushToTalk; disabled: boolean; statusId: string }) {
  const { press, release, active, available, waiting } = ptt;
  const busy = ptt.session.phase === "thinking" || ptt.session.phase === "speaking";
  const start = () => {
    if (!disabled) void press();
  };

  useEffect(() => {
    if (!available) return;
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && (active || waiting)) {
        e.preventDefault();
        // Through cancelTurn, so Escape also leaves hands-free instead of it listening again.
        ptt.controller.cancelTurn();
      } else if (e.key === "Escape" && !e.defaultPrevented && busy) {
        // S18: Escape also stops Jarvis thinking or speaking.
        e.preventDefault();
        ptt.controller.cancelTurn();
      } else if (e.code === "Space" && !e.repeat && !disabled && spaceIsFree(e.target)) {
        e.preventDefault();
        void press();
      }
    };
    const up = (e: globalThis.KeyboardEvent) => {
      if (e.code === "Space" && spaceIsFree(e.target)) release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [available, active, waiting, busy, disabled, press, release, ptt.controller]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && active) {
      e.preventDefault();
      e.stopPropagation();
      ptt.controller.cancelTurn();
    } else if ((e.key === " " || e.key === "Enter") && !e.repeat) {
      e.preventDefault();
      start();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      release();
    }
  };
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start();
  };
  const listening = ptt.state.status === "listening";

  return (
    <button
      type="button"
      className={`btn-mic${active ? " btn-mic-active" : ""}`}
      aria-label="Hold to talk"
      aria-pressed={active}
      aria-disabled={disabled || !available || undefined}
      aria-describedby={statusId}
      onPointerDown={onPointerDown}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
      </svg>
      <span
        aria-hidden="true"
        className="mic-level"
        style={{ transform: `scaleX(${listening ? Math.max(0.08, ptt.level) : 0})` }}
      />
    </button>
  );
}

function statusText(ptt: PushToTalk, autoSend: boolean): string {
  const s = ptt.state;
  if (!ptt.available) return ptt.explained ? (ptt.unavailableReason ?? "") : "";
  // While Jarvis has the floor (S18).
  if (s.status === "idle" && !s.hint) {
    if (ptt.session.phase === "thinking") return "Thinking… Escape stops the reply.";
    if (ptt.session.phase === "speaking") return "Speaking. Escape stops, or hold to talk to interrupt.";
  }
  switch (s.status) {
    case "starting":
      return "Opening the microphone…";
    case "listening":
      if (ptt.handsFree)
        return ptt.hearing ? "Hearing you… pause to send." : "Hands-free: just talk. Escape stops listening.";
      return autoSend ? "Listening. Let go to send." : "Listening. Let go to finish.";
    case "finishing":
      return "Finishing…";
    case "error":
      return s.message ?? VOICE_ERROR_MESSAGES[s.code];
    case "idle":
      if (ptt.handsFree && ptt.waiting)
        return "Say “Hey Jarvis” to start. Heard on this device only; nothing is sent until then. Escape stops.";
      if (ptt.handsFree) return "Hands-free is on. Listening resumes when Jarvis has finished.";
      return s.hint === "hold" ? "Hold the button, or the Space bar, while you speak." : "";
    default:
      return "";
  }
}

/**
 * The voice status line (announced), with the orb and live captions of both sides (shown, not announced: the
 * conversation itself carries the words for screen readers).
 */
export function VoiceStatus({
  ptt,
  autoSend,
  id,
  outputLevel = () => null,
}: {
  ptt: PushToTalk;
  autoSend: boolean;
  id: string;
  /** How loud Jarvis's voice is now, for the orb. */
  outputLevel?: () => number | null;
}) {
  const s = ptt.state;
  const session = ptt.session;
  const heard = s.status === "listening" || s.status === "finishing" ? s : null;
  const isError = s.status === "error" || (!ptt.available && ptt.explained);
  const { controller } = ptt;
  const level = useCallback(
    () => (controller.getSnapshot().session.phase === "listening" ? controller.getSnapshot().level : outputLevel()),
    [controller, outputLevel],
  );
  const said = session.phase === "thinking" || session.phase === "speaking" ? session.said : "";
  // Shown whenever the microphone is open, however it is listening (the status line says how).
  const micOn = ptt.active || ptt.waiting || ptt.monitoring;
  return (
    <div className="voice-status" data-error={isError || undefined} data-phase={session.phase}>
      {micOn ? (
        <span className="mic-on" aria-hidden="true">
          Mic on
        </span>
      ) : null}
      {session.phase !== "idle" ? <VoiceOrb phase={session.phase} level={level} /> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p id={id} role="status" className="m-0">
          {statusText(ptt, autoSend)}
        </p>
        {heard && (heard.final || heard.interim) ? (
          <p aria-hidden="true" className="voice-caption m-0 text-ink">
            {heard.final} <span className="text-muted italic">{heard.interim}</span>
          </p>
        ) : null}
        {said ? (
          <p aria-hidden="true" className="voice-caption m-0 text-muted">
            <span className="font-semibold">You:</span> {said}
          </p>
        ) : null}
        {session.phase === "speaking" ? (
          <p aria-hidden="true" className="voice-caption m-0 text-ink">
            <span className="font-semibold">Jarvis:</span> {session.sentence}
          </p>
        ) : null}
      </div>
    </div>
  );
}

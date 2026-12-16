import { type KeyboardEvent, type PointerEvent, useEffect } from "react";
import { VOICE_ERROR_MESSAGES } from "../../voice/ports";
import type { usePushToTalk } from "./usePushToTalk";

export type PushToTalk = ReturnType<typeof usePushToTalk>;

/** Space starts talking unless the user is typing or on another control that Space would operate. */
const SPACE_BELONGS_TO = "input, textarea, select, button, a, [contenteditable], [role]";
const spaceIsFree = (target: EventTarget | null) => !(target instanceof Element && target.closest(SPACE_BELONGS_TO));

/**
 * Hold to talk: pointer down, Space or Enter on the button, or Space anywhere that isn't a control.
 * Escape cancels. Described by the VoiceStatus line (`statusId`).
 */
export function MicButton({ ptt, disabled, statusId }: { ptt: PushToTalk; disabled: boolean; statusId: string }) {
  const { press, release, cancel, active, available } = ptt;
  const start = () => {
    if (!disabled) void press();
  };

  useEffect(() => {
    if (!available) return;
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && active) {
        e.preventDefault();
        cancel();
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
  }, [available, active, disabled, press, release, cancel]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && active) {
      e.preventDefault();
      e.stopPropagation();
      cancel();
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
  switch (s.status) {
    case "starting":
      return "Opening the microphone…";
    case "listening":
      return autoSend ? "Listening. Let go to send." : "Listening. Let go to finish.";
    case "finishing":
      return "Finishing…";
    case "error":
      return s.message ?? VOICE_ERROR_MESSAGES[s.code];
    case "idle":
      return s.hint === "hold" ? "Hold the button, or the Space bar, while you speak." : "";
    default:
      return "";
  }
}

/** The voice status line (announced) and the words heard so far (shown, not announced). */
export function VoiceStatus({ ptt, autoSend, id }: { ptt: PushToTalk; autoSend: boolean; id: string }) {
  const s = ptt.state;
  const heard = s.status === "listening" || s.status === "finishing" ? s : null;
  const isError = s.status === "error" || (!ptt.available && ptt.explained);
  return (
    <div className="voice-status" data-error={isError || undefined}>
      <p id={id} role="status" className="m-0">
        {statusText(ptt, autoSend)}
      </p>
      {heard && (heard.final || heard.interim) ? (
        <p aria-hidden="true" className="m-0 text-ink">
          {heard.final} <span className="text-muted italic">{heard.interim}</span>
        </p>
      ) : null}
    </div>
  );
}

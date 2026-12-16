import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { pickSpeechToText, type SpeechToTextSession, VoiceError } from "../../voice/ports";
import { IDLE, isActive, pushToTalk } from "../../voice/push-to-talk";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";

/**
 * Drives the recorder (permission, level meter) and the speech-to-text engine from the push-to-talk reducer.
 * `onTranscript` receives each finished transcript once.
 */
export function usePushToTalk(
  onTranscript: (text: string) => void,
  /** `prefer`: the engine id to use when this browser supports it; otherwise the first supported one. */
  opts: { language?: string; prefer?: string; onPress?: () => void } = {},
) {
  const engines = useVoiceEngines();
  const language = opts.language;
  const prefer = opts.prefer;
  const choice = useMemo(() => pickSpeechToText(engines, prefer), [engines, prefer]);
  const [state, dispatch] = useReducer(pushToTalk, IDLE);
  const [level, setLevel] = useState(0);
  // Pressing when voice is unavailable shows why, instead of doing nothing.
  const [explained, setExplained] = useState(false);
  // Each press gets a number; callbacks from an older press (cancelled, or a tap) are ignored.
  const pressId = useRef(0);
  const held = useRef(false);
  const session = useRef<SpeechToTextSession | null>(null);
  const deliver = useRef(onTranscript);
  deliver.current = onTranscript;
  const onPressRef = useRef(opts.onPress);
  onPressRef.current = opts.onPress;

  const closeMic = useCallback(() => {
    setLevel(0);
    void engines.recorder.stop();
  }, [engines]);

  const press = useCallback(async () => {
    const engine = choice.engine;
    if (!engine) return setExplained(true);
    if (held.current || session.current) return;
    const id = ++pressId.current;
    held.current = true;
    onPressRef.current?.();
    dispatch({ type: "press" });
    try {
      await engines.recorder.start({ onLevel: (l) => pressId.current === id && setLevel(l) });
    } catch (error) {
      if (pressId.current === id)
        dispatch({ type: "error", code: error instanceof VoiceError ? error.code : "failed" });
      held.current = false;
      return;
    }
    if (pressId.current !== id) return closeMic(); // cancelled while the microphone opened
    dispatch({ type: "mic-ready" });
    if (!held.current) return closeMic(); // a tap: released before the microphone opened
    const current = (f: () => void) => () => pressId.current === id && f();
    session.current = engine.start(
      { language },
      {
        onInterim: (text) => current(() => dispatch({ type: "interim", text }))(),
        onFinal: (text) => current(() => dispatch({ type: "final", text }))(),
        onError: (e) => current(() => dispatch({ type: "error", code: e.code, message: e.message }))(),
        onEnd: current(() => {
          session.current = null;
          held.current = false;
          closeMic();
          dispatch({ type: "end" });
        }),
      },
    );
  }, [choice, engines, language, closeMic]);

  const release = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    dispatch({ type: "release" });
    session.current?.stop();
  }, []);

  const cancel = useCallback(() => {
    pressId.current++;
    const wasOpen = held.current || session.current;
    held.current = false;
    session.current?.abort();
    session.current = null;
    dispatch({ type: "cancel" });
    if (wasOpen) closeMic();
  }, [closeMic]);

  useEffect(() => {
    if (state.status !== "done") return;
    deliver.current(state.text);
    dispatch({ type: "reset" });
  }, [state]);

  // Leaving the page (or unmounting) must never leave the microphone open.
  useEffect(() => cancel, [cancel]);

  return {
    state,
    level,
    active: isActive(state),
    available: choice.engine !== null,
    unavailableReason: choice.reason,
    explained,
    press,
    release,
    cancel,
    dismiss: () => dispatch({ type: "reset" }),
  };
}

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { playEarcon } from "../../voice/earcon";
import { pickSpeechToText } from "../../voice/ports";
import { isActive } from "../../voice/push-to-talk";
import { VoiceSessionController } from "../../voice/session-controller";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";

/** The conversation's voice session, shared by the composer, the orb and the chat (S18). */
export const VoiceSessionContext = createContext<VoiceSessionController | null>(null);

/**
 * Push-to-talk on the conversation's VoiceSessionController (or a controller of its own outside one): it
 * drives the recorder (permission, level meter) and the speech-to-text engine. `onTranscript` receives each
 * finished transcript once.
 */
export function usePushToTalk(
  onTranscript: (text: string) => void,
  /** `prefer`: the engine id to use when this browser supports it; otherwise the first supported one. */
  opts: {
    language?: string;
    prefer?: string;
    onPress?: () => void;
    /** Hands-free (S19): the pause that ends a turn, and which detectors to use. */
    silenceMs?: number;
    vadEngine?: "auto" | "energy";
    /** Barge-in (S20): while hands-free, talking over Jarvis interrupts it. */
    bargeIn?: boolean;
    /** Wake word (S21): wait for "Hey Jarvis" before each hands-free turn. */
    wakeWord?: boolean;
    wakeSensitivity?: number;
  } = {},
) {
  const engines = useVoiceEngines();
  const choice = useMemo(() => pickSpeechToText(engines, opts.prefer), [engines, opts.prefer]);
  const shared = useContext(VoiceSessionContext);
  const [own] = useState(() => (shared ? null : new VoiceSessionController({ recorder: engines.recorder })));
  const controller = shared ?? (own as VoiceSessionController);
  const vad = useMemo(
    () => (engines.voiceActivity ?? []).filter((d) => opts.vadEngine !== "energy" || d.id === "energy"),
    [engines, opts.vadEngine],
  );
  controller.configure({
    recorder: engines.recorder,
    choice,
    language: opts.language,
    onTranscript,
    onPress: opts.onPress,
    vad,
    silenceMs: opts.silenceMs,
    bargeIn: opts.bargeIn,
    wake: opts.wakeWord && engines.wakeWord?.isSupported() ? engines.wakeWord : null,
    wakeSensitivity: opts.wakeSensitivity,
    onWake: playEarcon,
  });
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  // Leaving the page (or unmounting) must never leave the microphone open.
  useEffect(
    () => () => {
      controller.setHandsFree(false);
      controller.cancel();
    },
    [controller],
  );
  const actions = useMemo(
    () => ({
      press: () => controller.press(),
      release: () => controller.release(),
      cancel: () => controller.cancel(),
      dismiss: () => controller.dismiss(),
      setHandsFree: (on: boolean) => controller.setHandsFree(on),
    }),
    [controller],
  );

  return {
    controller,
    state: snap.ptt,
    session: snap.session,
    level: snap.level,
    active: isActive(snap.ptt),
    available: choice.engine !== null,
    unavailableReason: choice.reason,
    explained: snap.explained,
    handsFree: snap.handsFree,
    detector: snap.detector,
    hearing: snap.hearing,
    waiting: snap.waiting,
    monitoring: snap.monitoring,
    ...actions,
  };
}

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toSpeakable } from "../../../shared/speech/speakable";
import { useOptionalToast } from "../../components/Toast";
import { pickTextToSpeech, VoiceError } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import type { VoicePrefs } from "./prefs";

export interface Speaker {
  available: boolean;
  /** The id of the message being read aloud, if any. */
  speakingId: string | null;
  /** Reads a Markdown reply aloud, replacing anything already being read. */
  speak(id: string, markdown: string): void;
  stop(): void;
}

const NONE: Speaker = { available: false, speakingId: null, speak: () => {}, stop: () => {} };
const SpeakerContext = createContext<Speaker>(NONE);

/** One reply is read aloud at a time, with the user's engine, voice, rate and pitch. Stops when unmounted. */
export function SpeakerProvider({ prefs, children }: { prefs: VoicePrefs; children: ReactNode }) {
  const engines = useVoiceEngines();
  const toast = useOptionalToast();
  const engine = useMemo(() => pickTextToSpeech(engines, prefs.ttsPrefer), [engines, prefs.ttsPrefer]);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const opts = useRef(prefs);
  opts.current = prefs;

  const stop = useCallback(() => {
    current.current?.abort();
    current.current = null;
    setSpeakingId(null);
  }, []);

  const speak = useCallback(
    (id: string, markdown: string) => {
      if (!engine) return;
      current.current?.abort();
      const text = toSpeakable(markdown);
      if (!text) return setSpeakingId(null);
      const controller = new AbortController();
      current.current = controller;
      setSpeakingId(id);
      const { voice, rate, pitch, language } = opts.current;
      engine
        .speak(text, { voice, rate, pitch, lang: language }, controller.signal)
        .catch((e) => {
          if (!controller.signal.aborted)
            toast?.show(e instanceof VoiceError ? e.message : "The reply couldn't be read aloud.", "error");
        })
        .finally(() => {
          if (current.current === controller) {
            current.current = null;
            setSpeakingId(null);
          }
        });
    },
    [engine, toast],
  );

  useEffect(() => stop, [stop]);

  const value = useMemo(
    () => ({ available: Boolean(engine), speakingId, speak, stop }),
    [engine, speakingId, speak, stop],
  );
  return <SpeakerContext.Provider value={value}>{children}</SpeakerContext.Provider>;
}

export const useSpeaker = () => useContext(SpeakerContext);

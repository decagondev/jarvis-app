import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { SentenceChunker, type SpokenSpan } from "../../../shared/speech/sentence-chunker";
import { useOptionalToast } from "../../components/Toast";
import { pickTextToSpeech, VoiceError } from "../../voice/ports";
import { SpeechQueue } from "../../voice/speech-queue";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import type { VoicePrefs } from "./prefs";

/** A reply being read while it is still being written: feed it the text so far, then end or cancel it. */
export interface LiveSpeech {
  /** The reply's whole Markdown so far; only the new part is used. */
  update(markdown: string): void;
  /** The reply is complete: say the rest, then finish. */
  end(): void;
  cancel(): void;
}

export interface Speaker {
  available: boolean;
  /** The id of the message being read aloud, if any. */
  speakingId: string | null;
  /**
   * The sentence being spoken right now: `text` as it is said (for captions) and `shown` as it appears in the
   * reply (S41), so the reply can highlight it even when normalisation changed its words. Notes have no `shown`.
   */
  spoken: { id: string; text: string; shown?: string } | null;
  /** Time from sending a message to the first sound of its reply, per reply id (S17). */
  firstAudioMs: Readonly<Record<string, number>>;
  /** Reads a whole Markdown reply aloud, replacing anything already being read. */
  speak(id: string, markdown: string): void;
  /** Starts reading a reply as it streams; `sentAt` (performance.now()) is when the user sent the message. */
  live(id: string, sentAt: number): LiveSpeech;
  stop(): void;
  /** Call from a click or key press so the browser lets later replies play. */
  unlock(): void;
  /** True from the moment a reply starts being read until it ends (synchronous, unlike speakingId). */
  isSpeaking(): boolean;
  /** How loud the speech is now, 0–1, or null when the engine can't tell (S18). */
  outputLevel(): number | null;
  /**
   * The reply being read now and how much of its Markdown has been spoken: up to the end of the sentence
   * playing (S20: an interrupted reply keeps only that). Null when nothing is being read.
   */
  spokenUpTo(): { id: string; end: number } | null;
}

const NO_LIVE: LiveSpeech = { update: () => {}, end: () => {}, cancel: () => {} };
const NONE: Speaker = {
  available: false,
  speakingId: null,
  spoken: null,
  firstAudioMs: {},
  speak: () => {},
  live: () => NO_LIVE,
  stop: () => {},
  unlock: () => {},
  isSpeaking: () => false,
  outputLevel: () => null,
  spokenUpTo: () => null,
};
const SpeakerContext = createContext<Speaker>(NONE);

/**
 * One reply is read aloud at a time, sentence by sentence, with the user's engine, voice, rate and pitch.
 * Sentences are spoken as soon as they are complete, the next ones made ready while one plays. Stops when
 * unmounted.
 */
export function SpeakerProvider({ prefs, children }: { prefs: VoicePrefs; children: ReactNode }) {
  const engines = useVoiceEngines();
  const toast = useOptionalToast();
  const engine = useMemo(() => pickTextToSpeech(engines, prefs.ttsPrefer), [engines, prefs.ttsPrefer]);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [spoken, setSpoken] = useState<Speaker["spoken"]>(null);
  const [firstAudioMs, setFirstAudioMs] = useState<Record<string, number>>({});
  const current = useRef<SpeechQueue | null>(null);
  const upTo = useRef<{ id: string; end: number } | null>(null);
  const opts = useRef(prefs);
  opts.current = prefs;

  const stop = useCallback(() => {
    current.current?.cancel();
    current.current = null;
    upTo.current = null;
    setSpeakingId(null);
    setSpoken(null);
  }, []);

  const unlock = useCallback(() => engine?.unlock?.(), [engine]);

  const live = useCallback(
    (id: string, sentAt?: number): LiveSpeech => {
      if (!engine) return NO_LIVE;
      current.current?.cancel();
      upTo.current = null;
      const { voice, rate, pitch, language } = opts.current;
      // Where each queued sentence ends in the reply's Markdown, and its on-screen words, by queue index.
      const ends: number[] = [];
      const shown: (string | undefined)[] = [];
      const queue: SpeechQueue = new SpeechQueue(
        engine,
        { voice, rate, pitch, lang: language },
        {
          onStart: (index, text) => {
            if (current.current === queue) upTo.current = { id, end: ends[index] ?? 0 };
            setSpoken({ id, text, shown: shown[index] });
            if (index === 0 && sentAt !== undefined) {
              const ms = Math.round(performance.now() - sentAt);
              setFirstAudioMs((m) => ({ ...m, [id]: ms }));
              console.info(`[jarvis] time to first audio: ${ms} ms (${engine.label})`);
            }
          },
          onError: (e) =>
            toast?.show(e instanceof VoiceError ? e.message : "The reply couldn't be read aloud.", "error"),
          onEnd: () => {
            if (current.current !== queue) return;
            current.current = null;
            upTo.current = null;
            setSpeakingId(null);
            setSpoken(null);
          },
        },
      );
      current.current = queue;
      setSpeakingId(id);
      const chunker = new SentenceChunker();
      let fed = 0;
      const enqueue = (spans: SpokenSpan[]) => {
        for (const span of spans) {
          if (queue.cancelled) return;
          ends.push(span.end);
          shown.push(span.shown);
          queue.push(span.text);
        }
      };
      const feed = (markdown: string) => {
        if (markdown.length <= fed) return;
        enqueue(chunker.pushSpans(markdown.slice(fed)));
        fed = markdown.length;
      };
      return {
        update: feed,
        end: () => {
          enqueue(chunker.flushSpans());
          queue.end();
        },
        cancel: () => queue.cancel(),
      };
    },
    [engine, toast],
  );

  const speak = useCallback(
    (id: string, markdown: string) => {
      unlock();
      const reading = live(id);
      reading.update(markdown);
      reading.end();
    },
    [live, unlock],
  );

  const isSpeaking = useCallback(() => current.current !== null, []);
  const spokenUpTo = useCallback(() => upTo.current, []);
  const outputLevel = useCallback(() => (engine?.outputLevel ? engine.outputLevel() : null), [engine]);

  useEffect(() => stop, [stop]);

  const value = useMemo(
    () => ({
      available: Boolean(engine),
      speakingId,
      spoken,
      firstAudioMs,
      speak,
      live,
      stop,
      unlock,
      isSpeaking,
      outputLevel,
      spokenUpTo,
    }),
    [engine, speakingId, spoken, firstAudioMs, speak, live, stop, unlock, isSpeaking, outputLevel, spokenUpTo],
  );
  return <SpeakerContext.Provider value={value}>{children}</SpeakerContext.Provider>;
}

export const useSpeaker = () => useContext(SpeakerContext);

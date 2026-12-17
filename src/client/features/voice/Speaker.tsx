import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { SentenceChunker, type SpokenSpan } from "../../../shared/speech/sentence-chunker";
import { CUT_CUE, SpeakingBudget, type SpeakLimit } from "../../../shared/speech/speak-limit";
import { useOptionalToast } from "../../components/Toast";
import { pickTextToSpeech, VoiceError } from "../../voice/ports";
import { type SpeechFallback, SpeechQueue } from "../../voice/speech-queue";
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
  /**
   * Starts reading a reply as it streams; `sentAt` (performance.now()) is when the user sent the message. With a
   * `limit` (S42) it stops at the limit and says the rest is on screen; `from` skips what was already said.
   */
  live(id: string, sentAt?: number, opts?: SpeakOptions): LiveSpeech;
  /** Where the last reply read on its own stopped short (S42): the rest of it is still on screen. */
  cut: { id: string; end: number; shown?: string } | null;
  /** "Keep going" (S42): carries on reading a reply from where it stopped. False when there's nothing left. */
  resume(id: string, markdown: string, limit?: SpeakLimit): boolean;
  /** Says some sentences that aren't a reply's text, such as code read line by line (S42). */
  say(id: string, sentences: string[]): void;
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

export type SpeakOptions = { limit?: SpeakLimit; from?: number };

/** Said once, in the browser's voice, when it takes over from a failed server voice (S43). */
export const FALLBACK_NOTICE = "My usual voice isn't working, so I'll finish in this one.";

/** A short pause after a paragraph, a list item or a note (S42), as a person would take a breath. */
export const PARAGRAPH_PAUSE_MS = 250;

const NO_LIVE: LiveSpeech = { update: () => {}, end: () => {}, cancel: () => {} };
const NONE: Speaker = {
  available: false,
  speakingId: null,
  spoken: null,
  firstAudioMs: {},
  speak: () => {},
  live: () => NO_LIVE,
  cut: null,
  resume: () => false,
  say: () => {},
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
  // If a server voice fails part-way through a reply, the browser's own voice finishes it (S43).
  const fallback = useMemo((): SpeechFallback | undefined => {
    const browser = engines.textToSpeech.find((e) => e.id === "browser" && e.isSupported());
    return browser && engine && engine.id !== "browser" ? { engine: browser, notice: FALLBACK_NOTICE } : undefined;
  }, [engines, engine]);
  const fellBack = useCallback(
    () => toast?.show("The server voice stopped working, so this reply finishes in the browser's voice.", "info"),
    [toast],
  );
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [spoken, setSpoken] = useState<Speaker["spoken"]>(null);
  const [firstAudioMs, setFirstAudioMs] = useState<Record<string, number>>({});
  const current = useRef<SpeechQueue | null>(null);
  const upTo = useRef<{ id: string; end: number } | null>(null);
  // The end of the last sentence heard, kept after a stop, so "keep going" knows where to carry on (S42).
  const heard = useRef<{ id: string; end: number } | null>(null);
  const [cut, setCut] = useState<Speaker["cut"]>(null);
  const cutRef = useRef<Speaker["cut"]>(null);
  const markCut = useCallback((next: Speaker["cut"]) => {
    cutRef.current = next;
    setCut(next);
  }, []);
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
    (id: string, sentAt?: number, how: SpeakOptions = {}): LiveSpeech => {
      if (!engine) return NO_LIVE;
      current.current?.cancel();
      upTo.current = null;
      // A new reading replaces the marker of where the last one stopped short.
      markCut(null);
      const budget = new SpeakingBudget(how.limit ?? "all", opts.current.rate);
      let stopped = false;
      let lastSaid: { end: number; shown?: string } = { end: how.from ?? 0 };
      const { voice, rate, pitch, language } = opts.current;
      // Where each queued sentence ends in the reply's Markdown, and its on-screen words, by queue index.
      const ends: number[] = [];
      const shown: (string | undefined)[] = [];
      const queue: SpeechQueue = new SpeechQueue(
        engine,
        { voice, rate, pitch, lang: language },
        {
          onStart: (index, text) => {
            if (current.current === queue) {
              upTo.current = { id, end: ends[index] ?? 0 };
              heard.current = upTo.current;
            }
            setSpoken({ id, text, shown: shown[index] });
            if (index === 0 && sentAt !== undefined) {
              const ms = Math.round(performance.now() - sentAt);
              setFirstAudioMs((m) => ({ ...m, [id]: ms }));
              console.info(`[jarvis] time to first audio: ${ms} ms (${engine.label})`);
            }
          },
          onError: (e) =>
            toast?.show(e instanceof VoiceError ? e.message : "The reply couldn't be read aloud.", "error"),
          onFallback: fellBack,
          onEnd: () => {
            if (current.current !== queue) return;
            current.current = null;
            upTo.current = null;
            setSpeakingId(null);
            setSpoken(null);
          },
        },
        2,
        fallback,
      );
      current.current = queue;
      setSpeakingId(id);
      const chunker = new SentenceChunker();
      let fed = 0;
      const enqueue = (spans: SpokenSpan[]) => {
        for (const span of spans) {
          if (queue.cancelled || stopped) return;
          if (how.from !== undefined && span.end <= how.from) continue;
          if (!budget.accept(span)) {
            // More follows the limit: say so once, and mark where speech stopped.
            stopped = true;
            ends.push(lastSaid.end);
            shown.push(undefined);
            queue.push(CUT_CUE);
            markCut({ id, end: lastSaid.end, shown: lastSaid.shown });
            return;
          }
          ends.push(span.end);
          shown.push(span.shown);
          queue.push(span.text, span.lineEnd ? { pauseAfterMs: PARAGRAPH_PAUSE_MS } : {});
          lastSaid = { end: span.end, shown: span.shown };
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
    [engine, toast, markCut, fallback, fellBack],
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

  const resume = useCallback(
    (id: string, markdown: string, limit?: SpeakLimit) => {
      unlock();
      // Where it stopped short, else the last sentence heard (after "stop"), else nowhere to carry on from.
      const from = cutRef.current?.id === id ? cutRef.current.end : heard.current?.id === id ? heard.current.end : null;
      if (from === null || !markdown.slice(from).trim()) return false;
      const reading = live(id, undefined, { limit, from });
      reading.update(markdown);
      reading.end();
      return true;
    },
    [live, unlock],
  );

  const say = useCallback(
    (id: string, sentences: string[]) => {
      if (!engine) return;
      unlock();
      current.current?.cancel();
      upTo.current = null;
      const { voice, rate, pitch, language } = opts.current;
      // Already speakable sentences (code read line by line): no chunker, and nothing on screen to highlight.
      const queue: SpeechQueue = new SpeechQueue(
        engine,
        { voice, rate, pitch, lang: language },
        {
          onStart: (_index, text) => setSpoken({ id, text }),
          onError: (e) => toast?.show(e instanceof VoiceError ? e.message : "That couldn't be read aloud.", "error"),
          onFallback: fellBack,
          onEnd: () => {
            if (current.current !== queue) return;
            current.current = null;
            setSpeakingId(null);
            setSpoken(null);
          },
        },
        2,
        fallback,
      );
      current.current = queue;
      setSpeakingId(id);
      for (const text of sentences) queue.push(text, { pauseAfterMs: PARAGRAPH_PAUSE_MS });
      queue.end();
    },
    [engine, toast, unlock, fallback, fellBack],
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
      cut,
      resume,
      say,
      stop,
      unlock,
      isSpeaking,
      outputLevel,
      spokenUpTo,
    }),
    [
      engine,
      speakingId,
      spoken,
      firstAudioMs,
      speak,
      live,
      cut,
      resume,
      say,
      stop,
      unlock,
      isSpeaking,
      outputLevel,
      spokenUpTo,
    ],
  );
  return <SpeakerContext.Provider value={value}>{children}</SpeakerContext.Provider>;
}

export const useSpeaker = () => useContext(SpeakerContext);

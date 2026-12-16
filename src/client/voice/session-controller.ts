// Orchestrates one voice turn through injected ports (S18): the recorder and speech-to-text engine it drives
// itself, and the chat and speaker, which report what they are doing. No engine is imported here; the
// push-to-talk and voice-session reducers hold every state, so this class only wires events to them.
import {
  type AudioRecorder,
  type SpeechToTextChoice,
  type SpeechToTextSession,
  VOICE_ERROR_MESSAGES,
  type VoiceActivityDetector,
  type VoiceActivitySession,
  VoiceError,
} from "./ports";
import { IDLE, isActive, type PushToTalkEvent, type PushToTalkState, pushToTalk } from "./push-to-talk";
import { SESSION_IDLE, type VoiceSessionEvent, type VoiceSessionState, voiceSession } from "./voice-session";

export interface VoiceSessionDeps {
  recorder: AudioRecorder;
  /** The speech-to-text engine to use, or why voice is unavailable. */
  choice: SpeechToTextChoice;
  language?: string;
  /** Each finished transcript, once: the composer sends it or puts it in the box. */
  onTranscript: (text: string) => void;
  /** The user started talking (stop any reply being read: barge-in). */
  onPress?: () => void;
  /** Escape while Jarvis is thinking or speaking: stop the reply and its speech. */
  stopReply?: () => void;
  /** Hands-free (S19): speech detectors, best first (later ones are fallbacks), and the pause that ends a turn. */
  vad?: VoiceActivityDetector[];
  silenceMs?: number;
}

export interface VoiceSnapshot {
  ptt: PushToTalkState;
  session: VoiceSessionState;
  /** Microphone level, 0–1, while listening. */
  level: number;
  /** Pressed while voice is unavailable: show why. */
  explained: boolean;
  /** Hands-free mode (S19): listening re-arms by itself, and a pause ends what you say. */
  handsFree: boolean;
  /** The speech detector in use while hands-free ("Silero" or "loudness"). */
  detector: string | null;
  /** Hands-free has heard speech in the current turn. */
  hearing: boolean;
}

const NO_CHOICE: SpeechToTextChoice = { engine: null, reason: "Voice input isn't set up." };
/** Hands-free listening with no speech this long starts afresh, so silent audio isn't kept. */
export const NO_SPEECH_RESET_MS = 30_000;
const now = () => (typeof performance === "object" ? performance.now() : Date.now());

export class VoiceSessionController {
  private deps: VoiceSessionDeps;
  private snapshot: VoiceSnapshot = {
    ptt: IDLE,
    session: SESSION_IDLE,
    level: 0,
    explained: false,
    handsFree: false,
    detector: null,
    hearing: false,
  };
  private readonly listeners = new Set<() => void>();
  // Each press gets a number; callbacks from an older press (cancelled, or a tap) are ignored.
  private pressId = 0;
  private held = false;
  private stt: SpeechToTextSession | null = null;
  // Hands-free: the current turn was opened by the mode (not a held button), its detector, and a reset timer.
  private armed = false;
  private arming = false;
  private vad: VoiceActivitySession | null = null;
  private noSpeech: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: Partial<VoiceSessionDeps> & Pick<VoiceSessionDeps, "recorder">) {
    this.deps = { choice: NO_CHOICE, onTranscript: () => {}, ...deps };
  }

  /** Updates the dependencies (they change with settings and renders); never notifies. */
  configure(deps: Partial<VoiceSessionDeps>) {
    this.deps = { ...this.deps, ...deps };
  }

  get available() {
    return this.deps.choice.engine !== null;
  }
  get unavailableReason() {
    return this.deps.choice.reason;
  }

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: Partial<VoiceSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const l of this.listeners) l();
    if (this.snapshot.handsFree) this.maybeArm();
  }

  private mic(event: PushToTalkEvent, session?: VoiceSessionEvent) {
    const ptt = pushToTalk(this.snapshot.ptt, event);
    let s = session ? voiceSession(this.snapshot.session, session) : this.snapshot.session;
    if (ptt.status === "error" && this.snapshot.ptt.status !== "error") {
      if (this.snapshot.handsFree && (ptt.code === "no-speech" || ptt.code === "network")) {
        // Hands-free heard nothing worth sending: listen again quietly rather than show an error.
        this.set({ ptt: IDLE, session: voiceSession(s, { type: "cancel" }) });
        return;
      }
      if (this.snapshot.handsFree) this.set({ handsFree: false, detector: null });
      s = voiceSession(s, { type: "fail", message: ptt.message ?? VOICE_ERROR_MESSAGES[ptt.code] });
    }
    if (ptt.status === "idle" && ptt.hint === "hold") s = voiceSession(s, { type: "cancel" });
    if (ptt.status === "done") {
      this.set({ ptt: IDLE, session: voiceSession(s, { type: "transcribed" }) });
      this.deps.onTranscript(ptt.text);
      return;
    }
    if (ptt !== this.snapshot.ptt || s !== this.snapshot.session) this.set({ ptt, session: s });
  }

  private session(event: VoiceSessionEvent) {
    const s = voiceSession(this.snapshot.session, event);
    if (s !== this.snapshot.session) this.set({ session: s });
  }

  private closeMic() {
    this.vad?.stop();
    this.vad = null;
    clearTimeout(this.noSpeech);
    this.armed = false;
    if (this.snapshot.level !== 0 || this.snapshot.hearing) this.set({ level: 0, hearing: false });
    void this.deps.recorder.stop();
  }

  /** Starts listening (pointer down, Space or Enter held). */
  async press(): Promise<void> {
    const engine = this.deps.choice.engine;
    if (!engine) {
      if (!this.snapshot.explained) this.set({ explained: true });
      return;
    }
    if (this.held || this.stt) return;
    const id = ++this.pressId;
    this.held = true;
    this.deps.onPress?.();
    this.mic({ type: "press" }, { type: "listen" });
    try {
      await this.deps.recorder.start({
        onLevel: (level) => {
          if (this.pressId !== id) return;
          this.set({ level });
          this.vad?.level(level, now());
        },
      });
    } catch (error) {
      if (this.pressId === id) this.mic({ type: "error", code: error instanceof VoiceError ? error.code : "failed" });
      this.held = false;
      return;
    }
    if (this.pressId !== id) return this.closeMic(); // cancelled while the microphone opened
    this.mic({ type: "mic-ready" });
    if (!this.held) return this.closeMic(); // a tap: released before the microphone opened
    const current =
      <A extends unknown[]>(f: (...a: A) => void) =>
      (...a: A) => {
        if (this.pressId === id) f(...a);
      };
    this.stt = engine.start(
      { language: this.deps.language },
      {
        onInterim: current((text: string) => this.mic({ type: "interim", text })),
        onFinal: current((text: string) => this.mic({ type: "final", text })),
        onError: current((e: VoiceError) => this.mic({ type: "error", code: e.code, message: e.message })),
        onEnd: current(() => {
          this.stt = null;
          this.held = false;
          this.closeMic();
          this.mic({ type: "end" });
        }),
      },
    );
  }

  /** Let go: the engine finishes the transcript. A hands-free turn ends by itself, at a pause. */
  release() {
    if (this.armed) return;
    this.finish();
  }

  private finish() {
    if (!this.held) return;
    this.held = false;
    this.mic({ type: "release" }, { type: "release" });
    this.stt?.stop();
  }

  /** Discards what is being heard and closes the microphone. */
  cancel() {
    this.pressId++;
    const wasOpen = this.held || this.stt;
    this.held = false;
    this.stt?.abort();
    this.stt = null;
    if (isActive(this.snapshot.ptt)) this.mic({ type: "cancel" }, { type: "cancel" });
    if (wasOpen) this.closeMic();
  }

  /** Escape: cancels whatever the turn is doing, listening, thinking or speaking. */
  cancelTurn() {
    const phase = this.snapshot.session.phase;
    if (isActive(this.snapshot.ptt)) {
      // Escape while hands-free is listening leaves hands-free; otherwise it would only listen again.
      if (this.snapshot.handsFree) this.set({ handsFree: false, detector: null });
      return this.cancel();
    }
    if (phase === "thinking" || phase === "speaking") {
      this.deps.stopReply?.();
      this.session({ type: "cancel" });
    }
  }

  /** Turns hands-free mode on (listening starts at once, when Jarvis is quiet) or off (closing the mic). */
  setHandsFree(on: boolean) {
    if (on === this.snapshot.handsFree) return;
    if (on && !this.deps.choice.engine) {
      if (!this.snapshot.explained) this.set({ explained: true });
      return;
    }
    this.set({ handsFree: on, detector: on ? this.snapshot.detector : null });
    if (!on && (this.armed || this.arming)) this.cancel();
  }

  private maybeArm() {
    queueMicrotask(() => {
      const s = this.snapshot;
      if (!s.handsFree || this.arming || this.held || this.stt || isActive(s.ptt)) return;
      // The microphone stays closed while Jarvis thinks or speaks (no barge-in), so it can't hear itself.
      if (s.session.phase !== "idle") return;
      void this.arm();
    });
  }

  private async arm() {
    this.arming = true;
    this.armed = true;
    try {
      await this.press();
    } finally {
      this.arming = false;
    }
    const id = this.pressId;
    if (!this.held || !this.stt) {
      this.armed = false;
      return;
    }
    const stream = this.deps.recorder.stream?.() ?? null;
    let heard = false;
    for (const detector of this.deps.vad ?? []) {
      if (!detector.isSupported()) continue;
      try {
        const session = await detector.start(
          { stream, silenceMs: this.deps.silenceMs ?? 900 },
          {
            onSpeechStart: () => {
              if (this.pressId !== id) return;
              heard = true;
              clearTimeout(this.noSpeech);
              this.set({ hearing: true });
            },
            // A pause after speech ends the turn, exactly like letting go of the button.
            onSpeechEnd: () => {
              if (this.pressId === id && heard) this.finish();
            },
          },
        );
        if (this.pressId !== id) return session.stop();
        this.vad = session;
        this.set({ detector: detector.label });
        break;
      } catch {
        // Try the next detector (Silero failing to load falls back to loudness).
      }
    }
    if (!this.vad) {
      this.set({ handsFree: false, detector: null });
      this.cancel();
      this.set({
        session: voiceSession(this.snapshot.session, {
          type: "fail",
          message: "Hands-free couldn't start a speech detector.",
        }),
      });
      return;
    }
    this.noSpeech = setTimeout(() => {
      if (this.pressId !== id || heard) return;
      this.cancel(); // drops the silent recording; hands-free arms again straight away
    }, NO_SPEECH_RESET_MS);
  }

  dismiss() {
    this.mic({ type: "reset" }, { type: "dismiss" });
  }

  // What the chat and the speaker report.
  turnStarted(text: string) {
    this.session({ type: "turn", text });
  }
  speechStarted(sentence: string) {
    this.session({ type: "speech", sentence });
  }
  speechEnded() {
    this.session({ type: "quiet" });
  }
  replyEnded(speaking: boolean) {
    this.session({ type: "reply-end", speaking });
  }
}

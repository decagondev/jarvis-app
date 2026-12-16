// Orchestrates one voice turn through injected ports (S18): the recorder and speech-to-text engine it drives
// itself, and the chat and speaker, which report what they are doing. No engine is imported here; the
// push-to-talk and voice-session reducers hold every state, so this class only wires events to them.
import {
  type AudioRecorder,
  type SpeechToTextChoice,
  type SpeechToTextSession,
  VOICE_ERROR_MESSAGES,
  type VoiceActivityDetector,
  type VoiceActivityHandlers,
  type VoiceActivitySession,
  VoiceError,
  type WakeWordDetector,
  type WakeWordSession,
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
  /**
   * Barge-in (S20): while hands-free and Jarvis is speaking, the microphone stays open to hear the user start
   * talking over it. Off by default (Jarvis may hear itself without headphones).
   */
  bargeIn?: boolean;
  /** How long speech must last before it interrupts; shorter sounds are ignored. */
  bargeInMs?: number;
  /** The user talked over Jarvis: stop the reply and its speech, keeping only what was said. */
  onBargeIn?: () => void;
  /**
   * Wake word (S21): with a detector, hands-free waits for "Hey Jarvis" on this device before each turn, and
   * nothing is recorded or recognised until it is heard.
   */
  wake?: WakeWordDetector | null;
  wakeSensitivity?: number;
  /** The wake word was heard (play the earcon). */
  onWake?: () => void;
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
  /** Hands-free is waiting for the wake word (S21). */
  waiting: boolean;
  /** Barge-in: the microphone is listening (detector only) while Jarvis speaks. */
  monitoring: boolean;
}

const NO_CHOICE: SpeechToTextChoice = { engine: null, reason: "Voice input isn't set up." };
/** Hands-free listening with no speech this long starts afresh, so silent audio isn't kept. */
export const NO_SPEECH_RESET_MS = 30_000;
/** Speech over Jarvis must last this long to interrupt it: a cough, a click or an echo of its voice won't. */
export const BARGE_IN_MIN_MS = 400;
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
    waiting: false,
    monitoring: false,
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
  // Barge-in: the microphone is open only to hear the user start talking over Jarvis, and the guard timer.
  private monitoring = false;
  private bargeTimer: ReturnType<typeof setTimeout> | undefined;
  // Wake word: the microphone is open only for the on-device detector.
  private wakeArmed = false;
  private wakeSession: WakeWordSession | null = null;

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
    clearTimeout(this.bargeTimer);
    this.wakeSession?.stop();
    this.wakeSession = null;
    this.armed = false;
    this.monitoring = false;
    this.wakeArmed = false;
    const s = this.snapshot;
    if (s.level !== 0 || s.hearing || s.waiting || s.monitoring) {
      this.set({ level: 0, hearing: false, waiting: false, monitoring: false });
    }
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
    if (this.monitoring) this.stopMonitor(); // holding the button while Jarvis speaks takes over the microphone
    if (this.wakeArmed) this.stopWaiting(); // holding the button needs no wake word
    const id = ++this.pressId;
    this.held = true;
    this.deps.onPress?.();
    this.mic({ type: "press" }, { type: "listen" });
    try {
      await this.openMic();
    } catch (error) {
      if (this.pressId === id) this.mic({ type: "error", code: error instanceof VoiceError ? error.code : "failed" });
      this.held = false;
      return;
    }
    if (this.pressId !== id) return this.closeMic(); // cancelled while the microphone opened
    this.mic({ type: "mic-ready" });
    if (!this.held) return this.closeMic(); // a tap: released before the microphone opened
    this.startStt(id, engine);
  }

  // The meter outlives a press when the microphone is handed on (wake word → turn), so levels go to whatever
  // is listening now rather than to the press that opened it.
  private openMic(record = true) {
    return this.deps.recorder.start({
      record,
      onLevel: (level) => {
        this.vad?.level(level, now());
        if (this.held) this.set({ level });
      },
    });
  }

  private startStt(id: number, engine: NonNullable<SpeechToTextChoice["engine"]>) {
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
    const wasOpen = this.held || this.stt || this.monitoring || this.arming || this.wakeArmed;
    this.held = false;
    this.stt?.abort();
    this.stt = null;
    if (isActive(this.snapshot.ptt)) this.mic({ type: "cancel" }, { type: "cancel" });
    if (wasOpen) this.closeMic();
  }

  /** Escape: cancels whatever the turn is doing, listening, thinking or speaking. */
  cancelTurn() {
    const phase = this.snapshot.session.phase;
    if (isActive(this.snapshot.ptt) || this.wakeArmed) {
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
    if (!on && (this.armed || this.arming || this.monitoring || this.wakeArmed)) this.cancel();
  }

  private maybeArm() {
    queueMicrotask(() => {
      const s = this.snapshot;
      const bargeIn = s.handsFree && this.deps.bargeIn && s.session.phase === "speaking";
      if (this.monitoring && !this.arming && !bargeIn) this.stopMonitor(); // Jarvis finished: listen normally
      if (!s.handsFree || this.arming || this.monitoring || this.wakeArmed || this.held || this.stt || isActive(s.ptt))
        return;
      if (bargeIn) return void this.monitor();
      // Without barge-in the microphone stays closed while Jarvis thinks or speaks, so it can't hear itself.
      if (s.session.phase !== "idle") return;
      void (this.deps.wake ? this.waitForWake(this.deps.wake) : this.arm());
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
    let heard = false;
    const started = await this.startDetector(id, {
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
    });
    if (this.pressId !== id) return;
    if (!started) {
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

  /** Starts the first detector that works; false if none could start (or the turn was cancelled meanwhile). */
  private async startDetector(id: number, handlers: VoiceActivityHandlers): Promise<boolean> {
    const stream = this.deps.recorder.stream?.() ?? null;
    for (const detector of this.deps.vad ?? []) {
      if (!detector.isSupported()) continue;
      try {
        const session = await detector.start({ stream, silenceMs: this.deps.silenceMs ?? 900 }, handlers);
        if (this.pressId !== id) {
          session.stop();
          return false;
        }
        this.vad = session;
        this.set({ detector: detector.label });
        return true;
      } catch {
        // Try the next detector (Silero failing to load falls back to loudness).
      }
    }
    return false;
  }

  /**
   * Barge-in (S20): opens the microphone while Jarvis speaks, with a detector but no speech-to-text, so
   * nothing is sent anywhere until the user has talked over Jarvis for BARGE_IN_MIN_MS.
   */
  private async monitor() {
    const id = ++this.pressId;
    this.monitoring = true;
    this.arming = true;
    let barged = false;
    try {
      await this.openMic(false); // nothing is recorded unless the user talks over Jarvis
      if (this.pressId !== id) return;
      const started = await this.startDetector(id, {
        onSpeechStart: () => {
          if (this.pressId !== id || !this.monitoring) return;
          // The recording so far is Jarvis's own voice: start it again so it begins with the user.
          this.deps.recorder.restart?.();
          clearTimeout(this.bargeTimer);
          this.bargeTimer = setTimeout(() => {
            if (this.barge(id)) barged = true;
          }, this.deps.bargeInMs ?? BARGE_IN_MIN_MS);
        },
        onSpeechEnd: () => {
          if (this.pressId !== id) return;
          if (barged)
            this.finish(); // the pause after the interruption sends it
          else clearTimeout(this.bargeTimer); // too short to count
        },
      });
      if (this.pressId === id && !started)
        this.stopMonitor(); // no detector: Jarvis just finishes speaking
      else if (this.pressId === id) this.set({ monitoring: true });
    } catch {
      if (this.pressId === id) this.stopMonitor(); // no microphone: barge-in quietly unavailable this time
    } finally {
      this.arming = false;
    }
    if (this.snapshot.handsFree) this.maybeArm(); // Jarvis may have finished speaking while this started
    if (this.pressId !== id && !this.held && !this.stt && !this.monitoring && !this.arming) {
      void this.deps.recorder.stop(); // closed while the microphone opened
    }
  }

  /**
   * Wake word (S21): opens the microphone for the on-device detector only (no recording, no speech-to-text).
   * "Hey Jarvis" plays the earcon and starts a hands-free turn on the same microphone.
   */
  private async waitForWake(wake: WakeWordDetector) {
    const id = ++this.pressId;
    this.wakeArmed = true;
    this.arming = true;
    let failure: string | null = null;
    try {
      await this.openMic(false);
      if (this.pressId !== id) return;
      const session = await wake.start(
        { stream: this.deps.recorder.stream?.() ?? null, sensitivity: this.deps.wakeSensitivity ?? 0.5 },
        {
          onWake: () => {
            if (this.pressId === id && this.wakeSession) this.woke();
          },
          onError: () => {
            if (this.pressId === id) this.leaveHandsFree("The wake word detector stopped working.");
          },
        },
      );
      if (this.pressId !== id) return session.stop();
      this.wakeSession = session;
      this.set({ waiting: true, detector: wake.label });
    } catch (error) {
      if (this.pressId === id) {
        failure =
          error instanceof VoiceError && error.code !== "failed"
            ? VOICE_ERROR_MESSAGES[error.code]
            : "The wake word detector couldn't start.";
      }
    } finally {
      this.arming = false;
    }
    if (failure) this.leaveHandsFree(failure);
  }

  private woke() {
    this.wakeSession?.stop();
    this.wakeSession = null;
    this.wakeArmed = false;
    this.set({ waiting: false });
    this.deps.onWake?.();
    this.deps.recorder.restart?.(); // recording starts now, with the user's words
    void this.arm();
  }

  /** Stops waiting for the wake word but keeps the microphone open for the turn that takes over. */
  private stopWaiting() {
    this.pressId++;
    this.wakeSession?.stop();
    this.wakeSession = null;
    this.wakeArmed = false;
    this.set({ waiting: false });
    this.deps.recorder.restart?.();
  }

  private leaveHandsFree(message: string) {
    this.set({ handsFree: false, detector: null });
    this.cancel();
    this.set({ session: voiceSession(this.snapshot.session, { type: "fail", message }) });
  }

  private stopMonitor() {
    if (!this.monitoring) return;
    this.pressId++;
    this.closeMic();
  }

  /** The guard passed: stop Jarvis and take the floor, the speech-to-text joining the open microphone. */
  private barge(id: number): boolean {
    const engine = this.deps.choice.engine;
    if (this.pressId !== id || !this.monitoring || !engine) return false;
    this.monitoring = false;
    this.armed = true;
    this.held = true;
    this.set({ monitoring: false });
    this.deps.onBargeIn?.();
    this.mic({ type: "press" }, { type: "interrupt" });
    this.mic({ type: "mic-ready" });
    this.set({ hearing: true });
    this.startStt(id, engine);
    return true;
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

// Orchestrates one voice turn through injected ports (S18): the recorder and speech-to-text engine it drives
// itself, and the chat and speaker, which report what they are doing. No engine is imported here; the
// push-to-talk and voice-session reducers hold every state, so this class only wires events to them.
import {
  type AudioRecorder,
  type SpeechToTextChoice,
  type SpeechToTextSession,
  VOICE_ERROR_MESSAGES,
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
}

export interface VoiceSnapshot {
  ptt: PushToTalkState;
  session: VoiceSessionState;
  /** Microphone level, 0–1, while listening. */
  level: number;
  /** Pressed while voice is unavailable: show why. */
  explained: boolean;
}

const NO_CHOICE: SpeechToTextChoice = { engine: null, reason: "Voice input isn't set up." };

export class VoiceSessionController {
  private deps: VoiceSessionDeps;
  private snapshot: VoiceSnapshot = { ptt: IDLE, session: SESSION_IDLE, level: 0, explained: false };
  private readonly listeners = new Set<() => void>();
  // Each press gets a number; callbacks from an older press (cancelled, or a tap) are ignored.
  private pressId = 0;
  private held = false;
  private stt: SpeechToTextSession | null = null;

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
  }

  private mic(event: PushToTalkEvent, session?: VoiceSessionEvent) {
    const ptt = pushToTalk(this.snapshot.ptt, event);
    let s = session ? voiceSession(this.snapshot.session, session) : this.snapshot.session;
    if (ptt.status === "error" && this.snapshot.ptt.status !== "error") {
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
    if (this.snapshot.level !== 0) this.set({ level: 0 });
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
      await this.deps.recorder.start({ onLevel: (level) => this.pressId === id && this.set({ level }) });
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

  /** Let go: the engine finishes the transcript. */
  release() {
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
    if (isActive(this.snapshot.ptt)) return this.cancel();
    if (phase === "thinking" || phase === "speaking") {
      this.deps.stopReply?.();
      this.session({ type: "cancel" });
    }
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

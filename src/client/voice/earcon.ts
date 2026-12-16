// The wake word's earcon (S21): two short rising tones, so the user knows Jarvis is listening before speaking on.
// Quiet, under a quarter of a second, made with Web Audio (no file to load).

export const EARCON_NOTES = [660, 880] as const;
const NOTE_S = 0.09;

let shared: AudioContext | null = null;

export function playEarcon(make: () => AudioContext | null = defaultContext) {
  const ctx = shared ?? make();
  if (!ctx) return;
  shared = ctx;
  try {
    void ctx.resume?.().catch(() => {});
    const start = ctx.currentTime + 0.01;
    EARCON_NOTES.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = start + i * NOTE_S;
      osc.type = "sine";
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.15, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_S);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + NOTE_S);
    });
  } catch {
    // A missing chime must never stop the turn.
  }
}

function defaultContext(): AudioContext | null {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: new () => AudioContext };
  const Ctx = g.AudioContext ?? g.webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

/** For tests: forget the shared context. */
export const resetEarcon = () => {
  shared = null;
};

// Voice activity from loudness alone (S19), as a pure step function: the fallback when the Silero model can't
// load, and light enough to run anywhere. Speech starts when the level stays above the threshold for
// `minSpeechMs`, and ends after `silenceMs` below it. The threshold rises with the room's noise floor.

export interface EnergyVadOptions {
  /** The lowest level that counts as speech, 0–1. */
  threshold: number;
  /** Quiet this long after speech ends the turn. */
  silenceMs: number;
  /** Louder than the threshold this long before it counts as speech (ignores clicks and taps). */
  minSpeechMs: number;
}

export const ENERGY_VAD_DEFAULTS: EnergyVadOptions = { threshold: 0.12, silenceMs: 900, minSpeechMs: 200 };

export interface EnergyVadState {
  speaking: boolean;
  /** When the level last went above the threshold (while not yet speaking). */
  loudSince: number | null;
  /** When the level last went below the threshold (while speaking). */
  quietSince: number | null;
  /** A slow average of the level between utterances: the room's noise. */
  floor: number;
}

export const ENERGY_VAD_START: EnergyVadState = { speaking: false, loudSince: null, quietSince: null, floor: 0 };

/** The current speech threshold: the configured one, or well above the room's noise if that is louder. */
export const thresholdFor = (state: EnergyVadState, opts: EnergyVadOptions) =>
  Math.max(opts.threshold, state.floor * 2.5);

export function energyVad(
  state: EnergyVadState,
  level: number,
  now: number,
  opts: EnergyVadOptions = ENERGY_VAD_DEFAULTS,
): { state: EnergyVadState; event?: "start" | "end" } {
  const loud = level >= thresholdFor(state, opts);
  if (!state.speaking) {
    const floor = loud ? state.floor : state.floor * 0.95 + level * 0.05;
    if (!loud) return { state: { ...state, loudSince: null, floor } };
    const loudSince = state.loudSince ?? now;
    if (now - loudSince >= opts.minSpeechMs) {
      return { state: { speaking: true, loudSince: null, quietSince: null, floor }, event: "start" };
    }
    return { state: { ...state, loudSince, floor } };
  }
  if (loud) return { state: { ...state, quietSince: null } };
  const quietSince = state.quietSince ?? now;
  if (now - quietSince >= opts.silenceMs) {
    return { state: { ...ENERGY_VAD_START, floor: state.floor }, event: "end" };
  }
  return { state: { ...state, quietSince } };
}

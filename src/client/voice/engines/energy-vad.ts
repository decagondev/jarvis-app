// The loudness-based voice activity detector (S19): no model to download, so it is always available and is
// the fallback when Silero can't load.
import { ENERGY_VAD_DEFAULTS, ENERGY_VAD_START, energyVad } from "../energy-vad";
import type { VoiceActivityDetector, VoiceActivityHandlers, VoiceActivitySession } from "../ports";

export class EnergyVoiceActivityDetector implements VoiceActivityDetector {
  readonly id = "energy";
  readonly label = "loudness";

  isSupported() {
    return true;
  }

  async start(input: { silenceMs: number }, h: VoiceActivityHandlers): Promise<VoiceActivitySession> {
    const opts = { ...ENERGY_VAD_DEFAULTS, silenceMs: input.silenceMs };
    let state = ENERGY_VAD_START;
    let stopped = false;
    return {
      level(level, now) {
        if (stopped) return;
        const step = energyVad(state, level, now, opts);
        state = step.state;
        if (step.event === "start") h.onSpeechStart();
        if (step.event === "end") h.onSpeechEnd();
      },
      stop() {
        stopped = true;
      },
    };
  }
}

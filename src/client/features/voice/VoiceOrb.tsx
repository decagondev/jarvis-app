import { useEffect, useRef } from "react";
import type { VoicePhase } from "../../voice/voice-session";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The orb (S18): its colour and motion say whether Jarvis is listening, thinking or speaking. While listening it
 * swells with the microphone level and while speaking with the voice (`level`); an engine that can't measure its
 * voice (null) gets a gentle pulse instead. With reduced motion it only changes colour.
 */
export function VoiceOrb({ phase, level }: { phase: VoicePhase; level: () => number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const read = useRef(level);
  read.current = level;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--orb-level", "0");
    delete el.dataset.pulse;
    if ((phase !== "listening" && phase !== "speaking") || reducedMotion()) return;
    let frame = 0;
    let smooth = 0;
    const tick = () => {
      const l = read.current();
      if (l === null) el.dataset.pulse = "true";
      else {
        smooth = smooth * 0.7 + l * 0.3;
        el.style.setProperty("--orb-level", smooth.toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  return <span ref={ref} aria-hidden="true" className="voice-orb" data-phase={phase} />;
}

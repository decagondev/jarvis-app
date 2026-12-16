// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceOrb } from "./VoiceOrb";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const frames = () => new Promise((r) => setTimeout(r, 120));
const orb = () => document.querySelector(".voice-orb") as HTMLElement;

describe("VoiceOrb (S18)", () => {
  it("swells with the level while listening or speaking", async () => {
    render(<VoiceOrb phase="speaking" level={() => 0.8} />);
    await frames();
    expect(orb().dataset.phase).toBe("speaking");
    expect(Number(orb().style.getPropertyValue("--orb-level"))).toBeGreaterThan(0.3);
    expect(orb().getAttribute("aria-hidden")).toBe("true");
  });

  it("pulses when the engine can't measure its voice, and stays still while thinking", async () => {
    const { rerender } = render(<VoiceOrb phase="speaking" level={() => null} />);
    await frames();
    expect(orb().dataset.pulse).toBe("true");
    rerender(<VoiceOrb phase="thinking" level={() => 1} />);
    await frames();
    expect(orb().dataset.pulse).toBeUndefined();
    expect(orb().style.getPropertyValue("--orb-level")).toBe("0");
  });

  it("respects reduced motion: no animation frames at all", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    const raf = vi.spyOn(globalThis, "requestAnimationFrame");
    render(<VoiceOrb phase="listening" level={() => 0.9} />);
    await frames();
    expect(raf).not.toHaveBeenCalled();
    expect(orb().style.getPropertyValue("--orb-level")).toBe("0");
  });
});

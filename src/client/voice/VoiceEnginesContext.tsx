import { createContext, type ReactNode, useContext } from "react";
import type { VoiceEngines } from "./ports";

/** No engines: voice input reports that it is unavailable. Used when no provider is mounted (most tests). */
export const NO_VOICE_ENGINES: VoiceEngines = {
  recorder: {
    isSupported: () => false,
    start: async () => {},
    stop: async () => null,
  },
  speechToText: [],
  textToSpeech: [],
};

const VoiceEnginesContext = createContext<VoiceEngines>(NO_VOICE_ENGINES);

/** Supplies the voice engines to features, so features never import an engine (dependency inversion). */
export function VoiceEnginesProvider({ engines, children }: { engines: VoiceEngines; children: ReactNode }) {
  return <VoiceEnginesContext.Provider value={engines}>{children}</VoiceEnginesContext.Provider>;
}

export const useVoiceEngines = () => useContext(VoiceEnginesContext);

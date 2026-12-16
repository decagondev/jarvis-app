// The engines the app ships with. Voice settings choose which one is preferred; where the browser has no
// recognition of its own, the server engine is used.
import type { VoiceEngines } from "../ports";
import { BrowserSpeechToText } from "./browser-stt";
import { BrowserTextToSpeech } from "./browser-tts";
import { EnergyVoiceActivityDetector } from "./energy-vad";
import { MediaRecorderAudioRecorder } from "./media-recorder";
import { OpenWakeWordDetector } from "./open-wake-word";
import { ServerSpeechToText } from "./server-stt";
import { ServerTextToSpeech } from "./server-tts";
import { SileroVoiceActivityDetector } from "./silero-vad";

export function createVoiceEngines(): VoiceEngines {
  const recorder = new MediaRecorderAudioRecorder();
  return {
    recorder,
    speechToText: [new BrowserSpeechToText(), new ServerSpeechToText(recorder)],
    textToSpeech: [new BrowserTextToSpeech(), new ServerTextToSpeech()],
    voiceActivity: [new SileroVoiceActivityDetector(), new EnergyVoiceActivityDetector()],
    wakeWord: new OpenWakeWordDetector(),
  };
}

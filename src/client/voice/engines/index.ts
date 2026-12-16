// The engines the app ships with, in order of preference. Server speech-to-text joins the list in S14.
import type { VoiceEngines } from "../ports";
import { BrowserSpeechToText } from "./browser-stt";
import { MediaRecorderAudioRecorder } from "./media-recorder";

export function createVoiceEngines(): VoiceEngines {
  return { recorder: new MediaRecorderAudioRecorder(), speechToText: [new BrowserSpeechToText()] };
}

// Response bodies in each provider's documented shape for a short English clip ("Hello Jarvis, what's
// the time?"), trimmed to the fields that matter. Used by the SpeechToText contract suite.

/** OpenAI `gpt-4o-mini-transcribe` with `response_format=json`: text only. */
export const OPENAI_JSON = { text: " Hello Jarvis, what's the time? " };

/** Whisper `verbose_json` (OpenAI `whisper-1`, Groq `whisper-large-v3-turbo`): language as a name. */
export const WHISPER_VERBOSE = {
  task: "transcribe",
  language: "english",
  duration: 2.36,
  text: "Hello Jarvis, what's the time?",
  segments: [{ id: 0, start: 0, end: 2.36, text: " Hello Jarvis, what's the time?" }],
  x_groq: { id: "req_01" },
};

/** Workers AI `@cf/openai/whisper-large-v3-turbo`. */
export const WORKERS_AI_WHISPER = {
  transcription_info: { language: "en", language_probability: 0.99, duration: 2.36, duration_after_vad: 2.1 },
  text: "Hello Jarvis, what's the time?",
  word_count: 5,
  segments: [{ start: 0, end: 2.36, text: "Hello Jarvis, what's the time?" }],
  vtt: "WEBVTT\n\n00:00.000 --> 00:02.360\nHello Jarvis, what's the time?",
};

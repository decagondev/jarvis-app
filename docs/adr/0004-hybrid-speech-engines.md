# ADR-0004: Hybrid Speech Engines (Browser, Server and Direct)

- **Status:** Accepted
- **Date:** 2026-12-15

## Context
Speech is central to Jarvis but engines vary widely: the Web Speech API is free but inconsistent across browsers; OpenAI, Groq and ElevenLabs are high quality but need keys; Workers AI offers keyless Whisper and TTS on the edge.

## Decision
- Speech engines are chosen per assistant for STT and TTS independently, from three families behind the same client ports:
  - **browser** — Web Speech `SpeechRecognition` / `speechSynthesis`, zero cost, default when available.
  - **server** — the client sends audio/text to `/api/stt` / `/api/tts`; the Worker calls OpenAI, Groq, ElevenLabs or Workers AI with the user's sealed key (or the AI binding).
  - **direct** — the browser calls a user-hosted endpoint (e.g. a local Whisper/Piper server) for full privacy.
- Low latency comes from sentence-level chunking and pipelined synthesis, not from a single realtime speech-to-speech model. A realtime model can be added later behind the voice session port.

## Consequences
- **Positive:** Works out of the box for free; quality and privacy are user choices; keys never reach the browser.
- **Negative:** More engines to test; browser engines behave differently per browser (RISK-09).

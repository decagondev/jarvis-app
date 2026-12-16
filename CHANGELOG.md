# Changelog

Generated from the conventional commits on `main` by `pnpm changelog`; edit commit messages, not this file. Dates are when each release was tagged.

## [0.1.0](https://github.com/decagondev/jarvis-app/releases/tag/v0.1.0) — 2026-12-16

### Features

- **pwa:** make Jarvis installable, with a web app manifest, icons and a service worker that caches only the app shell (never the API or audio), add a command palette on Ctrl/Cmd+K and keyboard shortcuts for a new conversation, switching assistant, the message box and help, load the signed-in app after sign-in, and record Lighthouse scores (accessibility 100) ([#91](https://github.com/decagondev/jarvis-app/pull/91))
- **resilience:** add per-user rate limits with Retry-After, fallback models per assistant that take a turn when the model is rate limited, failing or unreachable before it answers, speech retries with jittered backoff, spoken error messages for replies that would have been read aloud, pnpm vault:rotate to re-seal every key with a fresh vault key, and a fix for turns sent during a settings save (BUG-031) ([#90](https://github.com/decagondev/jarvis-app/pull/90))
- **usage:** add a usage, cost and latency dashboard, with a usage event for every chat turn, transcription and spoken reply, browser-direct turns and time to first audio included, cost estimates from published prices or a dated list-price table, Settings -> Usage with p50 and p95 latency by provider, model and day, and a formula-safe CSV export ([#88](https://github.com/decagondev/jarvis-app/pull/88))
- **web:** add web skills, with weather from Open-Meteo using a place or the device's location by consent, a web page reader behind the SSRF guard that checks every redirect and fences pages as untrusted, optional Brave web search behind an owner key, the Worker doing all fetching for browser-direct turns too, and turns that wait for their settings before choosing where to run ([#87](https://github.com/decagondev/jarvis-app/pull/87))
- **memory:** add long-term memory, saved only through a visible remember tool, with recall and forget tools, keyword recall into each turn marked as facts not instructions, shared or per-assistant scopes, the same store for Worker and browser-direct turns, and Settings -> Memory to edit, delete and clear ([#86](https://github.com/decagondev/jarvis-app/pull/86))
- **tools:** add tool calling, with a Tool port and registry that validates every call, one tool loop shared by the Worker and browser-direct turns, tool replay in the OpenAI and Anthropic formats under the shared chat contract, built-in date and time, calculator, unit conversion and on-device timers, per-assistant tool allow-lists, and tool calls shown in the transcript ([#85](https://github.com/decagondev/jarvis-app/pull/85))
- **assistants:** add assistant profiles, each a named persona with its own instructions and optionally its own temperature, model, speech engines, voice and wake word, with a default Jarvis, a quick switch on the main screen, conversations that keep the assistant they started with, safe export and import, and ownership checked on everything an assistant touches ([#83](https://github.com/decagondev/jarvis-app/pull/83))
- **voice:** add the "Hey Jarvis" wake word on this device, with openWakeWord models in a Web Worker fed by an AudioWorklet, hands-free waiting for it with nothing recorded or sent until it fires, an earcon, a Mic on badge, an opt-in setting with a sensitivity slider, and CPU measured at 4% of one core ([#82](https://github.com/decagondev/jarvis-app/pull/82))
- **voice:** add barge-in, so talking over Jarvis in hands-free stops the speech and the reply after a 400 ms guard, keeps only what was said on screen and in history through a prefix-only trim endpoint, and sends the new words at the pause ([#81](https://github.com/decagondev/jarvis-app/pull/81))
- **S19:** Hands-free mode with voice activity detection ([#80](https://github.com/decagondev/jarvis-app/pull/80))
- **voice:** add a pure voice session reducer for the whole turn, a session controller that drives the recorder and speech-to-text and follows the chat and speaker through injected ports, an orb that follows the microphone and the voice with reduced motion respected, live captions of both sides, and Escape to stop Jarvis thinking or speaking ([#79](https://github.com/decagondev/jarvis-app/pull/79))
- **voice:** speak replies while they stream with a pure sentence chunker, a speech queue that prepares the next sentences while one plays, gapless Web Audio playback for server voices, time to first audio measured and shown per turn, and the spoken sentence highlighted in the reply ([#77](https://github.com/decagondev/jarvis-app/pull/77))
- **speech:** add server text-to-speech through OpenAI, ElevenLabs and keyless Workers AI behind the speech engine registry, an /api/tts route that streams audio, ElevenLabs as a voice-only connection, a client engine that plays replies piece by piece, and a voice engine, connection, model and voice picker in Voice settings ([#76](https://github.com/decagondev/jarvis-app/pull/76))
- **voice:** read replies aloud with the browser's voices, a pure Markdown-to-speech step, Read aloud on every reply, auto-speak after spoken questions, barge-in when you start talking, and voice, speed, pitch and preview in Voice settings ([#75](https://github.com/decagondev/jarvis-app/pull/75))
- **speech:** add server speech-to-text through OpenAI, Groq Whisper and keyless Workers AI behind a speech engine registry, an /api/stt upload route with a size cap, engine, connection, model and language choices in Voice settings, and the server as the fallback for browsers without recognition ([#74](https://github.com/decagondev/jarvis-app/pull/74))
- **voice:** add microphone capture, push-to-talk with the talk button or Space bar, browser speech-to-text with live interim words, an auto-send setting, and capability detection that explains when voice input is unavailable ([#73](https://github.com/decagondev/jarvis-app/pull/73))
- **site:** add plan, quality and providers pages from committed snapshots, stage cards and live stats on the home page, and a test keeping the provider matrix in step with the presets ([#70](https://github.com/decagondev/jarvis-app/pull/70))
- **ollama:** add a browser-direct transport that calls local Ollama or OpenAI-compatible servers from the page with the shared adapters, saves turns through the API, checks reachability and documents OLLAMA_ORIGINS and tunnels ([#68](https://github.com/decagondev/jarvis-app/pull/68))
- **conversations:** persist conversations and messages in D1 with server-owned history, a context strategy, partial replies on stop, and a searchable history sidebar with rename and delete ([#67](https://github.com/decagondev/jarvis-app/pull/67))
- **chat:** add the Anthropic Messages streaming adapter, passing the shared ChatModel contract ([#66](https://github.com/decagondev/jarvis-app/pull/66))
- **chat:** stream chat over SSE through one OpenAI-compatible adapter with a shared contract, abort to the provider, and the chat UI with safe Markdown ([#65](https://github.com/decagondev/jarvis-app/pull/65))
- **models:** discover models per provider with a 24 h cache, a searchable model picker and a default connection and model ([#64](https://github.com/decagondev/jarvis-app/pull/64))
- **providers:** add every connection kind through the preset registry, the SSRF guard on server-side base URLs, sealed custom headers and a tester contract per kind ([#63](https://github.com/decagondev/jarvis-app/pull/63))
- **connections:** add the AES-256-GCM secrets vault, OpenAI provider connections with test, the Providers settings tab and a real-browser app audit ([#62](https://github.com/decagondev/jarvis-app/pull/62))
- **site:** add owner-gated publishing with a static-assets Worker, a strict CSP via _headers and a deploy workflow ([#57](https://github.com/decagondev/jarvis-app/pull/57))
- **site:** add devlog entry pages, the where-it-is-now card, the filterable bugs register and an Atom feed ([#56](https://github.com/decagondev/jarvis-app/pull/56))
- **site:** add the static project site generator with shared design tokens, search, a dev server and a real-browser audit ([#55](https://github.com/decagondev/jarvis-app/pull/55))
- **shell:** add the app shell, design tokens with a contrast test, UI primitives and the settings layout ([#54](https://github.com/decagondev/jarvis-app/pull/54))
- **auth:** add Better Auth accounts, a default-deny API guard, user settings and the sign-in screen ([#53](https://github.com/decagondev/jarvis-app/pull/53))
- **deploy:** add one-command Cloudflare deploy with remote migrations and a smoke test ([#52](https://github.com/decagondev/jarvis-app/pull/52))
- **db:** add the Drizzle migration pipeline, the app_settings table and a schema drift test ([#51](https://github.com/decagondev/jarvis-app/pull/51))
- **health:** S01 walking skeleton and D1 health check ([#50](https://github.com/decagondev/jarvis-app/pull/50))

### Fixes

- **site:** render the home stat cards as single cards and replace the ASCII architecture diagrams with themed, pre-rendered Mermaid diagrams ([#69](https://github.com/decagondev/jarvis-app/pull/69))
- **shell:** mobile drawer close button, focus handling and Escape, and a one-row phone header (BUG-012) ([#60](https://github.com/decagondev/jarvis-app/pull/60))
- **settings:** show the chosen theme at once and roll back the cache and page theme when saving fails (BUG-011) ([#59](https://github.com/decagondev/jarvis-app/pull/59))
- **client:** underline links in running text so they are not told apart by colour alone (BUG-010) ([#58](https://github.com/decagondev/jarvis-app/pull/58))

### Documentation

- **engineering:** add the testing strategy page, rewrite known gaps, publish the Ollama guide on the site, check every cited BUG and RISK id exists, and stop a failed quality snapshot from failing every later one ([#71](https://github.com/decagondev/jarvis-app/pull/71))
- record the Wave 0 close-out, the Stage 1 exit gate and the retrospective ([#61](https://github.com/decagondev/jarvis-app/pull/61))

### Maintenance

- **wave-4:** close out Wave 4 with production migrated to 0015 and deployed, the live audit, 31 live API checks of tools, memory, web skills and usage, the Stage 5 gate and retrospective, BUG-031 logged, and refreshed snapshots ([#89](https://github.com/decagondev/jarvis-app/pull/89))
- **wave-3:** close out Wave 3 with production migrated to 0012 and deployed, the live audit, the live API and wake word checks, the Stage 4 gate and retrospective, and refreshed snapshots ([#84](https://github.com/decagondev/jarvis-app/pull/84))
- **wave-2:** close out Wave 2 with production migrated to 0008 and deployed, the live audit and speech checks, the Stage 3 gate and retrospective, and refreshed snapshots ([#78](https://github.com/decagondev/jarvis-app/pull/78))
- **wave-1:** close out Wave 1 with production migrated and deployed, the live audit and encryption check, the Stage 2 gate and retrospective, and refreshed snapshots ([#72](https://github.com/decagondev/jarvis-app/pull/72))
- **github:** plan epic E12, the devlog site modelled on the Superboard project site ([#42](https://github.com/decagondev/jarvis-app/pull/42))
- **github:** make the repository public and protect main ([#41](https://github.com/decagondev/jarvis-app/pull/41))
- **github:** plan the Jarvis roadmap, architecture, process docs and GitHub tooling (824210c)

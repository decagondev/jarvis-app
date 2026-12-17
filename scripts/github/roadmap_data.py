#!/usr/bin/env python3
"""Single source for the Wave/Epic/Story/Feature/Slice plan.

Run `python scripts/github/roadmap_data.py` to regenerate `scripts/github/slices.json`
(consumed by bootstrap-github.py) and the slice catalogue section of
`docs/PRODUCT_ROADMAP.md` (between the GENERATED markers). Edit the plan here, not in
the generated files.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

DOD = [
    "Checks pass (`pnpm eval:gate`) and CI is green",
    "Tests at the right layers; security-relevant checks are mutation-checked (the test fails without the guard)",
    "UI reviewed in a real browser with axe and keyboard checks; voice features tried with a real microphone and speakers",
    "`docs/DEVLOG.md` and `docs/BUGS_AND_MITIGATIONS.md` updated with what was built, decisions and any bugs found",
    "Merged via PR with no attribution lines",
]

SITE_DOD = [
    "Checks pass (`pnpm eval:gate`, including the site build and its tests) and CI is green",
    "Output reviewed in a real browser in both themes and at phone width, with axe checks",
    "`docs/DEVLOG.md` updated with what was built, decisions and any bugs found; bugs logged in `docs/BUGS_AND_MITIGATIONS.md`",
    "Merged via PR with no attribution lines",
]

WAVES = [
    ("Wave 0 — Foundation", "wave:0", "Walking skeleton on Cloudflare (Hono + D1 + Vite React), CI and eval gate, deploy, auth, the app shell and the devlog site, published from day one (S01–S05, S30–S32)."),
    ("Wave 1 — The Brain", "wave:1", "Encrypted provider connections, model discovery and streaming text chat across OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama and custom APIs, plus the site's status and engineering pages (S06–S12, S33–S34)."),
    ("Wave 2 — Voice I/O", "wave:2", "Speech-to-text and text-to-speech engines (browser and server), voice picker and a low-latency streaming speech pipeline (S13–S17)."),
    ("Wave 3 — Hands-Free Assistant", "wave:3", "Voice session state machine and orb, VAD hands-free mode, barge-in, wake word and assistant profiles (S18–S22)."),
    ("Wave 4 — Skills & Memory", "wave:4", "Tool calling, long-term memory, web skills and a usage/latency dashboard (S23–S26)."),
    ("Wave 5 — Hardening & Release", "wave:5", "Rate limits, provider fallback, PWA and accessibility, screenshot docs the v0.1.0 release and the site's gallery and demo pages (S27–S29, S35)."),
    ("Wave 6 — Rich Replies", "wave:6", "Replies rendered the way a developer expects: polished Markdown, syntax-highlighted code, Mermaid diagrams and maths, all safe for untrusted model output and smooth while streaming (S36–S39)."),
    ("Wave 7 — Natural Voice", "wave:7", "Spoken replies that sound like a person talking: written for the ear, code and diagrams mentioned naturally, long answers summarised with voice commands to continue, and better voices (S40–S43)."),
    ("Wave 8 — Daily Driver & v0.2.0", "wave:8", "Image and file attachments, a conversation library, message editing and model comparison, then the v0.2.0 release (S44–S47)."),
]

EPICS = [
    ("E1", 0, "Platform Foundation & CI/CD", "A repeatable, type-safe Cloudflare Workers + Hono + D1 + Vite React pipeline with an eval gate, CI and a one-command deploy."),
    ("E2", 0, "Identity & App Shell", "Secure accounts and a responsive, themed shell that every later feature plugs into."),
    ("E3", 1, "Provider Connections & Secrets", "Users connect any supported LLM provider with keys that are encrypted at rest and never returned to the browser."),
    ("E4", 1, "Streaming Chat & Conversations", "One normalised streaming chat contract across every provider, with persisted conversations."),
    ("E5", 2, "Speech-to-Text (Ears)", "Turn the user's voice into text through interchangeable browser and server STT engines."),
    ("E6", 2, "Text-to-Speech (Mouth)", "Speak replies through interchangeable TTS engines with selectable voices and low time-to-first-audio."),
    ("E7", 3, "Conversational Voice Loop", "A natural, hands-free conversation: listen, think, speak, be interrupted, wake on a phrase."),
    ("E8", 3, "Assistant Profiles", "Named assistants that bundle persona, model and voice so the user can switch who they talk to."),
    ("E9", 4, "Skills & Memory", "Let the assistant act (tools) and remember (long-term memory) through a provider-agnostic tool contract."),
    ("E10", 4, "Observability & Usage", "Make cost, tokens and latency visible per provider, model and conversation."),
    ("E11", 5, "Resilience, PWA & Release", "Production hardening, installable app, accessibility and the first public release."),
    ("E12", 0, "Devlog Site & Project Story", "A public project site generated from the repo's own living docs and data (devlog, bugs and mitigations, plan, quality, engineering notes, gallery), styled like the app and unable to drift from the repo."),
    ("E13", 6, "Rich Replies", "Show code, Markdown, diagrams and maths properly in every reply, safely for untrusted model output and without jank while a reply streams."),
    ("E14", 7, "Natural Spoken Delivery", "Make spoken replies sound like a person talking: written for the ear, with code, tables and diagrams mentioned naturally, length under the user's control, and voices worth listening to."),
    ("E15", 8, "Daily Driver", "The everyday conveniences of a mature assistant: attachments, a conversation library, message actions and the v0.2.0 release."),
]

# Slices scheduled in a different wave from their epic's home wave (slice id -> wave index).
WAVE_OVERRIDE = {"S33": 1, "S34": 1, "S35": 5}
# Slices with a docs/site-appropriate definition of done.
DOD_OVERRIDE = {sid: SITE_DOD for sid in ("S30", "S31", "S32", "S33", "S34", "S35")}

# (id, epic, size, priority, title, user story id, user story, feature id, feature, acceptance criteria)
SLICES = [
    # ---------------- Wave 0 ----------------
    ("S01", "E1", "S", "p0", "Walking Skeleton & D1 Health Check",
     "US-1.1", "As a developer, I want a working local and remote D1 + Hono + React pipeline so every slice deploys cleanly.",
     "F1.1", "Edge runtime & health check",
     ["`wrangler.jsonc` with a D1 binding (`jarvis-db`) and SPA static assets via `@cloudflare/vite-plugin`",
      "Per-request Drizzle D1 middleware on the Hono context (no module-scope DB)",
      "`GET /api/health` pings D1 and returns `{ status: 'ok', db: 'connected' }`; 503 when D1 fails",
      "React calls `/api/health` through the typed Hono RPC client (`hc<AppType>`)",
      "In-memory SQLite D1 test harness (`node:sqlite`) with a failing-D1 fault injection test"]),
    ("S02", "E1", "M", "p0", "Schema Pipeline, CI & Eval Gate",
     "US-1.1", "As a developer, I want migrations, CI and one quality gate so main is always deployable.",
     "F1.2", "Schema migrations & CI",
     ["Drizzle config and an initial migration; `pnpm db:generate`, `db:migrate:local`, `db:migrate:remote` scripts",
      "`pnpm eval:gate` runs typecheck, the full test suite and a production build and exits non-zero on any failure",
      "GitHub Actions CI runs the eval gate on every pull request and on main, and the CI job is added as a required status check on the protected `main` branch",
      "`src/` layout per ARCHITECTURE.md: `shared/` (ports, validators, utils), `worker/` (modules, adapters), `client/` (features)",
      "ESLint or Biome with an import rule that stops `client/` from importing `worker/` runtime code (types only)"]),
    ("S03", "E1", "S", "p1", "One-Command Cloudflare Deploy & Smoke Test",
     "US-1.2", "As the owner, I want to deploy with one command and know the live app works.",
     "F1.3", "Deploy & smoke",
     ["`pnpm deploy` creates the D1 database if missing, applies remote migrations and runs `wrangler deploy`",
      "Required Worker secrets documented in `.dev.vars.example` and `docs/DEPLOYMENT.md` (`VAULT_KEY`, `BETTER_AUTH_SECRET`)",
      "`pnpm smoke` hits `/api/health` on a running Worker (local or the live URL) and fails loudly on error",
      "First live deploy done and its URL recorded in the devlog"]),
    ("S04", "E2", "M", "p0", "Accounts & Protected Routes (Better Auth)",
     "US-2.1", "As a user, I want to sign up and sign in so my providers, keys and conversations are private to me.",
     "F2.1", "Authentication",
     ["Better Auth (email + password) on D1, created per request; session cookie is HttpOnly, Secure, SameSite=Lax",
      "`requireUser` Hono middleware; every `/api/*` route except health and auth is guarded (route-table test proves it)",
      "Sign-up, sign-in and sign-out screens with accessible labels and inline validation errors",
      "Optional `SIGNUP_OPEN` env flag so the owner can close public sign-up",
      "Tests: unauthenticated calls get 401; one user cannot read another user's rows (mutation-checked)"]),
    ("S05", "E2", "M", "p1", "App Shell, Design Tokens & Settings Layout",
     "US-2.2", "As a user, I want a clean, responsive, themed app with a clear place for chat and settings.",
     "F2.2", "Shell & design system",
     ["Tailwind v4 design tokens (colour, spacing, radius, motion) with light/dark/system themes",
      "Layout: conversation sidebar, main assistant stage, settings area with tabs (Providers, Voice, Assistants, Account)",
      "Toast, dialog, empty-state and error-boundary primitives",
      "Works at 360 px wide; keyboard navigable; axe test on the shell passes"]),

    # ---------------- Wave 1 ----------------
    ("S06", "E3", "M", "p0", "Encrypted Secrets Vault & First Provider Connection (OpenAI)",
     "US-3.1", "As a user, I want to save my OpenAI API key safely and test it so the assistant can use my account.",
     "F3.1", "Secrets vault",
     ["`SecretVault` port with an AES-256-GCM implementation using WebCrypto and a `VAULT_KEY` Worker secret; random 12-byte IV per secret; key version stored for rotation",
      "`provider_connections` table (user, kind, label, base URL, encrypted key, iv, key version, extra headers JSON)",
      "CRUD routes; API responses only ever return a masked key (`sk-…abcd`), never ciphertext or plaintext (test asserts it)",
      "`POST /api/connections/:id/test` makes a cheap authenticated call and reports ok / auth error / network error",
      "Providers settings tab: add, edit, delete and test an OpenAI connection"]),
    ("S07", "E3", "M", "p0", "Provider Preset Registry & All Connection Kinds",
     "US-3.2", "As a user, I want to connect Anthropic, OpenRouter, Groq, xAI Grok, Ollama or my own API the same way.",
     "F3.2", "Provider registry",
     ["`ProviderRegistry` maps a kind to a preset (display name, default base URL, auth style, capabilities) and an adapter factory; adding a provider needs no edits to routes or UI (open/closed)",
      "Presets: `openai`, `anthropic`, `openrouter`, `groq`, `xai`, `ollama`, `custom` (OpenAI-compatible, user base URL + optional headers)",
      "Base URL validation: https required except `ollama`/`custom` in local dev; private/loopback hosts rejected on the server (SSRF guard, mutation-checked)",
      "Test-connection works for every kind (adapter contract test runs against a fake HTTP server per kind)",
      "Connection form adapts to the preset (key optional for Ollama, base URL editable for custom)"]),
    ("S08", "E3", "M", "p1", "Model Discovery & Default Model",
     "US-3.3", "As a user, I want to see the models my connection offers and pick a default so I don't type model ids.",
     "F3.3", "Model catalogue",
     ["`ModelCatalog` capability on adapters: OpenAI-style `/v1/models`, Anthropic `/v1/models`, Ollama `/api/tags`, OpenRouter metadata (context length, pricing)",
      "`models` cache table with refresh-on-demand and a 24 h TTL; manual model id entry as a fallback",
      "Model picker with search and capability badges (tools, vision, context window)",
      "User-level default connection + model saved in `user_settings`"]),
    ("S09", "E4", "L", "p0", "Streaming Chat Contract, OpenAI-Compatible Adapter & Chat UI",
     "US-4.1", "As a user, I want to type a message and watch the reply stream in, whatever provider I chose.",
     "F4.1", "Streaming chat",
     ["`ChatModel` port: `stream(request, signal): AsyncIterable<ChatEvent>` with normalised events (`delta`, `tool_call`, `usage`, `done`, `error`)",
      "`OpenAICompatibleChatModel` adapter serving openai, openrouter, groq, xai, ollama (`/v1`) and custom via preset config (Liskov: one contract test suite runs against every kind)",
      "`POST /api/chat` streams Server-Sent Events from the Worker; client abort cancels the upstream request",
      "Provider errors mapped to typed errors (auth, rate limit, context length, upstream) with friendly UI messages",
      "Chat UI: composer, streaming markdown, stop button, copy, retry"]),
    ("S10", "E4", "M", "p0", "Anthropic Streaming Adapter",
     "US-4.2", "As a user, I want to chat with Claude models through my Anthropic key.",
     "F4.2", "Anthropic adapter",
     ["`AnthropicChatModel` maps the normalised request to the Messages API (system prompt separated, `max_tokens` required) and maps SSE events back to `ChatEvent`",
      "Passes the same shared `ChatModel` contract test suite as the OpenAI-compatible adapter",
      "Usage (input/output tokens) captured from the stream",
      "Selectable in the model picker with no UI changes beyond the registry entry"]),
    ("S11", "E4", "M", "p1", "Conversation Persistence & History",
     "US-4.3", "As a user, I want my conversations saved so I can return to them later.",
     "F4.3", "Conversations",
     ["`conversations` and `messages` tables (role, content, provider, model, tokens, latency ms, created_at + rowid ordering)",
      "Assistant message persisted when the stream completes or is stopped (partial flag); context window trimming strategy behind a `ContextStrategy` port",
      "Sidebar: list, rename, delete, search conversations; auto-title from the first exchange",
      "Ownership enforced on every conversation route (IDOR test, mutation-checked)"]),
    ("S12", "E4", "M", "p1", "Ollama Local Reachability (Browser-Direct & Tunnel)",
     "US-4.4", "As a user running Ollama on my own machine, I want Jarvis to use it even though the Worker cannot see my localhost.",
     "F4.4", "Local models",
     ["`transport` on a connection: `server` (Worker proxies, needs a public/tunnel URL) or `browser` (client calls the endpoint directly)",
      "Client-side `ChatModel` implementation reuses the same OpenAI-compatible stream parser (shared package code, no duplication)",
      "Browser-direct connections store no key on the server; conversation still persisted via API",
      "Settings help text and `docs/OLLAMA.md`: `OLLAMA_ORIGINS`, Cloudflare Tunnel setup, mixed-content caveats",
      "Health indicator shows whether the local endpoint is reachable from the browser"]),

    # ---------------- Wave 2 ----------------
    ("S13", "E5", "M", "p0", "Mic Capture, Push-to-Talk & Browser STT",
     "US-5.1", "As a user, I want to hold a button (or key) and speak instead of typing.",
     "F5.1", "Capture & browser STT",
     ["`AudioRecorder` (MediaRecorder + getUserMedia) with permission states and a level meter",
      "Client `SpeechToText` port; `BrowserSpeechToText` engine on the Web Speech API with interim results shown live",
      "Push-to-talk button and Space-bar hold; transcript lands in the composer and auto-sends (configurable)",
      "Graceful capability detection: unsupported browsers fall back to server STT or show why voice is unavailable"]),
    ("S14", "E5", "M", "p0", "Server STT Engines (OpenAI, Groq Whisper, Workers AI)",
     "US-5.2", "As a user, I want accurate transcription from a provider I choose, in any browser.",
     "F5.2", "Server STT",
     ["Worker `SpeechToText` port with adapters: OpenAI (`gpt-4o-mini-transcribe`/`whisper-1`), Groq (`whisper-large-v3-turbo`), Cloudflare Workers AI Whisper (no key needed)",
      "`POST /api/stt` accepts webm/ogg/wav up to a size limit (validated), uses the user's connection key, returns text + language + duration",
      "STT engine and language selectable in Voice settings; engines registered in a `SpeechEngineRegistry`",
      "Contract tests per adapter with recorded fixture responses"]),
    ("S15", "E6", "S", "p0", "Browser TTS & Spoken Replies",
     "US-6.1", "As a user, I want Jarvis to speak its replies out loud.",
     "F6.1", "Browser TTS",
     ["Client `TextToSpeech` port; `BrowserTextToSpeech` engine on `speechSynthesis` with voice, rate and pitch",
      "Auto-speak toggle; replay button on any assistant message",
      "Markdown/code stripped to speakable text by a pure `toSpeakable()` function (unit tested)"]),
    ("S16", "E6", "M", "p0", "Server TTS Engines, Voice Picker & Preview",
     "US-6.2", "As a user, I want natural voices from OpenAI, ElevenLabs or Workers AI and to preview them.",
     "F6.2", "Server TTS",
     ["Worker `TextToSpeech` port with adapters: OpenAI (`gpt-4o-mini-tts`/`tts-1`), ElevenLabs, Workers AI (Deepgram Aura / MeloTTS)",
      "`POST /api/tts` streams audio (mp3/opus) back with the user's connection key; text length validated",
      "Voice catalogue per engine (static list or fetched), voice preview button, speed control",
      "ElevenLabs added as a TTS-only connection kind through the provider registry (interface segregation: no chat capability)"]),
    ("S17", "E6", "L", "p0", "Streaming Speech Pipeline (Sentence Chunking & Queued Playback)",
     "US-6.3", "As a user, I want Jarvis to start speaking within a second, not after the whole reply is written.",
     "F6.3", "Low-latency speech",
     ["Pure `SentenceChunker` turns a token stream into speakable chunks (handles abbreviations, numbers, code fences; unit tested)",
      "`SpeechQueue` synthesises chunk N+1 while chunk N plays; gapless playback via Web Audio; cancellable",
      "Time-to-first-audio measured and logged per turn (target < 1.5 s with a fast model + server TTS)",
      "Text shown in sync with what is being spoken (highlight the current sentence)"]),

    # ---------------- Wave 3 ----------------
    ("S18", "E7", "M", "p0", "Voice Session State Machine & Orb UI",
     "US-7.1", "As a user, I want to see at a glance whether Jarvis is listening, thinking or speaking.",
     "F7.1", "Voice session",
     ["Pure `voiceSession` reducer: `idle → listening → transcribing → thinking → speaking → idle` plus `error`; every transition unit tested",
      "`VoiceSessionController` orchestrates recorder, STT, chat and TTS ports through injected dependencies (no engine imports)",
      "Animated orb reacting to mic level and TTS output level; reduced-motion respected",
      "Live captions of both sides of the conversation; `Esc` cancels the current turn"]),
    ("S19", "E7", "M", "p0", "Hands-Free Mode with Voice Activity Detection",
     "US-7.2", "As a user, I want to just talk, without holding a button.",
     "F7.2", "VAD",
     ["`VoiceActivityDetector` port; Silero VAD (ONNX, `@ricky0123/vad-web`) implementation with an energy-threshold fallback",
      "End-of-speech detection with configurable silence timeout; continuous mode re-arms after Jarvis finishes speaking",
      "Echo cancellation / noise suppression constraints enabled; mic is muted while TTS plays unless barge-in is on",
      "Model assets served from the Worker's static assets with long cache headers"]),
    ("S20", "E7", "M", "p1", "Barge-In (Interrupt Jarvis by Speaking)",
     "US-7.3", "As a user, I want to cut Jarvis off mid-sentence and be heard straight away.",
     "F7.3", "Interruption",
     ["Speech detected while `speaking` aborts the TTS queue and the in-flight chat stream (AbortController end to end)",
      "The interrupted assistant message is saved as partial with the text actually spoken",
      "False-trigger guard (minimum speech duration) so Jarvis's own voice does not interrupt itself",
      "State-machine tests cover interrupt from every state"]),
    ("S21", "E7", "L", "p2", "Wake Word (\"Hey Jarvis\")",
     "US-7.4", "As a user, I want to say \"Hey Jarvis\" to start talking while the app is open.",
     "F7.4", "Wake word",
     ["`WakeWordDetector` port; openWakeWord ONNX (`hey_jarvis`) running in an AudioWorklet/Web Worker, fully on-device",
      "Opt-in setting with sensitivity slider; clear always-visible indicator when the mic is armed",
      "Wake → listening transition with an earcon; CPU usage measured and documented",
      "Privacy note: no audio leaves the device until the wake word fires (documented and tested by asserting no network calls)"]),
    ("S22", "E8", "M", "p1", "Assistant Profiles (Persona + Model + Voice)",
     "US-8.1", "As a user, I want named assistants (e.g. Jarvis, Coder, Tutor) each with its own personality, model and voice.",
     "F8.1", "Profiles",
     ["`assistants` table: name, system prompt, connection + model, temperature, STT engine, TTS engine + voice, wake word on/off",
      "Seeded default \"Jarvis\" persona; CRUD UI with live voice preview",
      "Quick switcher in the stage header; each conversation records which assistant it used",
      "Import/export an assistant as JSON (keys never included)"]),

    # ---------------- Wave 4 ----------------
    ("S23", "E9", "L", "p1", "Tool-Calling Framework & Built-in Tools",
     "US-9.1", "As a user, I want Jarvis to do things (tell the time, calculate, set a timer), not just talk.",
     "F9.1", "Tools",
     ["`Tool` port (name, JSON-schema params via Zod, `execute(ctx, args)`) and a `ToolRegistry`; server and client tools supported",
      "Normalised tool-call loop in the chat service: OpenAI-style `tools` and Anthropic `tool_use` both map to `ChatEvent.tool_call` (shared contract tests)",
      "Built-ins: current date/time (user time zone), calculator, timer/reminder (client), unit conversion",
      "Per-assistant tool allow-list; tool calls shown in the transcript and spoken summaries kept short",
      "Models without tool support degrade gracefully (tools hidden)"]),
    ("S24", "E9", "M", "p1", "Long-Term Memory",
     "US-9.2", "As a user, I want Jarvis to remember facts I tell it across conversations, and to see and delete them.",
     "F9.2", "Memory",
     ["`memories` table and `MemoryStore` port; `remember` / `recall` / `forget` tools",
      "Relevant memories injected into the system prompt (keyword match first; vector search via Vectorize recorded as a later option in an ADR)",
      "Memory manager UI: list, edit, delete, clear all; per-assistant memory scope option",
      "Nothing is remembered without the model calling the tool; each save is shown to the user"]),
    ("S25", "E9", "M", "p2", "Web Skills (Weather & Web Fetch)",
     "US-9.3", "As a user, I want to ask about the weather or a web page and get a spoken answer.",
     "F9.3", "Web skills",
     ["Weather tool on a keyless API (Open-Meteo) with geolocation consent",
      "Web fetch tool: fetch + readable-text extraction with SSRF guard (shared with S07), size and time limits",
      "Optional web search tool behind a configurable provider key",
      "Tool failures returned to the model as structured errors, not crashes"]),
    ("S26", "E10", "M", "p2", "Usage, Cost & Latency Dashboard",
     "US-10.1", "As a user, I want to see what each provider and model costs me and how fast it is.",
     "F10.1", "Usage",
     ["`usage_events` per turn: tokens in/out, STT seconds, TTS characters, TTFT, time-to-first-audio, total latency",
      "Cost estimates from a price table (OpenRouter pricing where available), clearly marked as estimates",
      "Dashboard: by provider, model and day; latency percentiles (p50/p95)",
      "Export as CSV"]),

    # ---------------- Wave 5 ----------------
    ("S27", "E11", "M", "p1", "Rate Limits, Provider Fallback & Resilient Errors",
     "US-11.1", "As a user, I want Jarvis to keep working when a provider is slow, rate limited or down.",
     "F11.1", "Resilience",
     ["Per-user rate limiting on `/api/chat`, `/api/stt`, `/api/tts` (Workers rate limiting binding or a D1 window counter)",
      "Optional fallback chain per assistant (e.g. Groq → OpenAI) on rate limit / 5xx before first token",
      "Retry with jittered backoff for idempotent calls; clear spoken + visual error messages",
      "Vault key rotation command (`pnpm vault:rotate`) re-encrypts all secrets"]),
    ("S28", "E11", "M", "p2", "PWA, Shortcuts & Accessibility Audit",
     "US-11.2", "As a user, I want to install Jarvis like an app and use it fully by keyboard or screen reader.",
     "F11.2", "PWA & a11y",
     ["Web app manifest, icons and a service worker that caches the shell (never API or audio responses)",
      "Command palette and documented shortcuts (push-to-talk, stop, new conversation, switch assistant)",
      "Every voice action has a non-voice equivalent; captions on by default; axe suite over all screens",
      "Lighthouse PWA and accessibility scores recorded in the devlog"]),
    ("S29", "E11", "M", "p1", "Screenshot Docs, Changelog & v0.1.0 Release",
     "US-11.3", "As the owner, I want the project documented and released so others can run and trust it.",
     "F11.3", "Release",
     ["Repeatable screenshot capture of key screens; README tour",
      "`CHANGELOG.md` generated from conventional commits; `docs/RELEASE_CHECKLIST.md`",
      "Live deployment updated, migrations applied, smoke test passing against production",
      "Tag `v0.1.0` and a GitHub Release with notes (no attribution lines)"]),

    # ---------------- E12: Devlog site (spans waves 0, 1 and 5) ----------------
    ("S30", "E12", "M", "p1", "Devlog Site Foundation & Design System",
     "US-12.1", "As the owner, I want a public project site built from the repo itself, so anyone can follow how Jarvis is built and the site can never drift from the docs.",
     "F12.1", "Site generator & design system",
     ["Static site generated from repo files by a dependency-light Node script (`pnpm site:build` → `site-dist/`, Node built-ins plus `marked`), recorded as ADR-0006",
      "Design tokens shared with the app (the S05 tokens file) with a light/dark toggle; WCAG AA contrast verified by a test in both themes",
      "Shared layout: header nav, footer with the snapshot date, skip link, responsive at 360 px, axe-clean",
      "Build-time search index with a small client-side matcher; `pnpm site:dev` serves on localhost and rebuilds on change",
      "CI builds the site on every PR; tests crawl the output for dead links and anchors; `docs/SITE.md` explains how it works"]),
    ("S31", "E12", "M", "p1", "Devlog & Bugs Pipeline from the Living Docs",
     "US-12.1", "As the owner, I want a public project site built from the repo itself, so anyone can follow how Jarvis is built and the site can never drift from the docs.",
     "F12.2", "Living docs pages",
     ["Every `## Entry #NNN` in `docs/DEVLOG.md` becomes a post page with an entry rail (entry number, date, Latest badge, slice/wave pills linking to issues) and sections for built, decisions, gotchas, metrics and next",
      "Parser handles the Jarvis meta line (`**Date:** | **Slice(s):** | **Wave:** | **Status:**`) and fails the build on a malformed entry (tested)",
      "Devlog index with a sticky \"Where it is now\" card (current stage, latest slice, slices done, waves done)",
      "Bugs & Mitigations page from `docs/BUGS_AND_MITIGATIONS.md`: risk and bug tables with severity, status and area filters that degrade to plain tables without JavaScript",
      "Atom feed of devlog entries"]),
    ("S32", "E12", "S", "p1", "Publish the Devlog Site (Owner-Gated)",
     "US-12.2", "As the owner, I want the site deployed to Cloudflare automatically, but only once I have approved publishing.",
     "F12.3", "Publishing",
     ["`wrangler.site.jsonc` static-assets Worker (`jarvis-site`) with a 404 page; generated `_headers` with a strict Content-Security-Policy (theme script allowed by hash), applied by the dev server and the audit too",
      "`pnpm site:deploy` refuses without `--owner-approved`; `.github/workflows/site.yml` deploys on merge to main only when the repository variable `SITE_DEPLOY_ENABLED` is `true`",
      "`pnpm site:audit` real-Chrome check: axe in both themes, phone-width overflow, the CSP, theme toggle, search and filters",
      "Site address kept in `site/data/links.json` and linked from the README and the devlog; a custom domain is the owner's call"]),
    ("S33", "E12", "M", "p2", "Home, Plan, Quality & Providers Pages",
     "US-12.3", "As a reader, I want to see at a glance where the project is, what is planned and how quality is proven.",
     "F12.4", "Project status pages",
     ["Home: stat cards (slices done, current stage, tests, bugs fixed), stage and wave cards with progress bars, latest devlog entry",
      "Plan pages: stages > waves > epics > slices with issue links, from a committed `site/data/plan.json` snapshot refreshed by `pnpm site:snapshot` (uses the owner's gh login)",
      "Quality page from `site/data/quality.json`: test counts by layer, the eval gate, contract suites per adapter, smoke scripts",
      "Providers & voices page showing the provider/engine capability matrix, kept in step with the roadmap matrix by a test"]),
    ("S34", "E12", "M", "p2", "Engineering Notes: Architecture, ADRs, Testing & Known Gaps",
     "US-12.3", "As a reader, I want to see at a glance where the project is, what is planned and how quality is proven.",
     "F12.5", "Engineering notes",
     ["How-it-works pages rendered from `docs/ARCHITECTURE.md`, with diagrams of the streaming chat flow and the voice pipeline",
      "ADR index and one page per ADR",
      "Testing strategy page from `docs/TESTING.md`: each layer and the bugs it caught, linked to register entries",
      "Known gaps page from `docs/KNOWN_GAPS.md`; a test checks that every BUG/RISK id cited in the docs exists in the register"]),
    ("S35", "E12", "M", "p2", "Gallery, Voice Demos, Latency & Release Pages",
     "US-12.3", "As a reader, I want to see at a glance where the project is, what is planned and how quality is proven.",
     "F12.6", "Showcase",
     ["Gallery and tour pages from the S29 screenshot index",
      "Short recorded voice demo clips (wake word → answer, barge-in) with full transcripts",
      "Latency page charting time-to-first-token and time-to-first-audio per provider from a committed usage snapshot",
      "Changelog and release pages generated from `CHANGELOG.md`; site linked from the GitHub Release"]),

    # ---------------- E13: Rich replies (Wave 6) ----------------
    ("S36", "E13", "M", "p0", "Markdown Rendering Polish & Streaming-Safe Blocks",
     "US-13.1", "As a user, I want replies formatted like a good chat app, with clear headings, lists, tables, quotes and code, so long answers are easy to read.",
     "F13.1", "Rich Markdown",
     ["Replies render GitHub-flavoured Markdown with app-styled typography: headings, nested and ordered lists, read-only task lists, tables in a scrollable wrapper, blockquotes, rules, strikethrough and footnotes; checked in both themes and at 360 px with axe",
      "Streaming-safe: an unclosed code fence, table or list renders as a partial block without layout jumps, and a finished reply renders exactly like a fresh render of the same text (tested)",
      "While streaming, only the blocks that changed re-render (tested), so a 20 KB reply streams without visible jank",
      "Every code block has a header with its language name and a keyboard-reachable Copy button that announces \"Copied\"; the reply's own Copy still copies the raw Markdown",
      "The sanitiser's guarantees hold for every new renderer hook (raw HTML shown as text, only http(s) and mailto links, no remote images), with mutation-checked tests"]),
    ("S37", "E13", "M", "p0", "Syntax Highlighting for Code Blocks",
     "US-13.1", "As a user, I want replies formatted like a good chat app, with clear headings, lists, tables, quotes and code, so long answers are easy to read.",
     "F13.2", "Syntax highlighting",
     ["Fenced code is highlighted by language with a lazily loaded highlighter (choice recorded in an ADR); the first page load does not grow, checked by a bundle budget in the gate",
      "Covers at least TypeScript, JavaScript, JSX/TSX, Python, Go, Rust, Java, C, C++, C#, Ruby, PHP, Swift, Kotlin, SQL, Bash, PowerShell, JSON, YAML, TOML, HTML, CSS, Markdown, Dockerfile and diff; common aliases (`ts`, `py`, `sh`, `ps1`, `yml`) map correctly; unknown or missing languages stay plain monospace",
      "Light and dark themes follow the app theme, and every token colour meets WCAG AA contrast on its background (tested)",
      "A block is highlighted once its fence closes, so streaming text stays plain until then; highlighting never blocks typing or speech, and a highlighter failure leaves the plain block",
      "Line numbers and a wrap toggle for blocks over 10 lines; diff blocks colour added and removed lines"]),
    ("S38", "E13", "M", "p1", "Mermaid Diagrams in Replies",
     "US-13.2", "As a user, I want diagrams the model writes in Mermaid to appear as real diagrams alongside the rest of the reply.",
     "F13.3", "Diagrams",
     ["A ```mermaid block renders as an SVG diagram in place, between the surrounding Markdown; Mermaid is lazy-loaded only when a reply contains a diagram",
      "Model output is untrusted: strict security level, no HTML labels or click handlers; tests show scripts, `javascript:` links and HTML inside labels are removed (mutation-checked)",
      "A diagram draws once its block closes. While streaming, or on a syntax error, the source shows as a highlighted code block with a short \"Couldn't draw this diagram\" note, and the rest of the reply is unaffected",
      "Matches the app theme in light and dark; wide diagrams scroll sideways; a toggle switches between diagram and source, with Copy source and Download SVG actions",
      "Each diagram has a text alternative (its type and title or first labels), and the source stays reachable by keyboard",
      "Render tests cover flowchart, sequence, class, state, ER, Gantt and pie diagrams"]),
    ("S39", "E13", "S", "p2", "Maths & Callout Blocks",
     "US-13.3", "As a user asking technical questions, I want equations and callouts shown properly.",
     "F13.4", "Maths and callouts",
     ["Inline `$...$` and display `$$...$$` maths render with a lazily loaded TeX renderer; prices like \"$5 and $10\" are left alone (tested)",
      "Invalid TeX shows as its source and never throws",
      "GitHub-style alerts (`> [!NOTE]`, `[!TIP]`, `[!WARNING]`, `[!CAUTION]`) render as callouts with an icon and a text label, not colour alone",
      "Maths and callouts are left out of speech cleanly for now; S41 gives them natural spoken notes"]),

    # ---------------- E14: Natural spoken delivery (Wave 7) ----------------
    ("S40", "E14", "M", "p0", "Replies Written for the Ear",
     "US-14.1", "As a user talking to Jarvis, I want spoken replies to sound like a person talking, not a document read aloud.",
     "F14.1", "Voice-aware prompting",
     ["When a turn will be spoken, the system prompt gains short voice guidance: lead with the answer, use short conversational sentences, describe rather than recite code, tables and links, and say what has been put on screen. Typed turns are unchanged. Tested for Worker and browser-direct turns",
      "A per-assistant Voice style setting: Conversational (default), Brief or Off, saved with the assistant (migration)",
      "The guidance follows the assistant's own persona prompt without replacing it, and survives tool rounds and provider fallback (order tested)",
      "An eval set of 10 prompts (a code question, a list, a comparison, a how-to, a diagram request and others) is run before and after, measuring spoken length and symbols left in the speech; results in the devlog"]),
    ("S41", "E14", "M", "p0", "Natural Spoken Notes & Text Normalisation",
     "US-14.1", "As a user talking to Jarvis, I want spoken replies to sound like a person talking, not a document read aloud.",
     "F14.2", "Speakable text",
     ["Code blocks are announced by language and with variety (\"I've put the Python on screen\", \"The SQL's on screen\"), never the same phrase twice in a row; neighbouring blocks merge into one note (\"I've put three snippets on screen\")",
      "Diagrams, tables, maths and callouts get their own notes (\"There's a flowchart on screen\", \"a table with four rows comparing price and speed\" from the header row); inline code is read only when short and word-like",
      "Text is normalised before speaking: version numbers, units (5 GB, 10 ms, 3.5 GHz), percentages, ranges, common abbreviations, arrows and symbols, file paths and long identifiers, with emoji dropped; table-driven tests",
      "One implementation serves the streaming sentence chunker and `toSpeakable`, so streamed and replayed speech say the same thing, and the on-screen highlight of the sentence being spoken still lines up (highlight tests extended)",
      "Listened to in a real browser with at least two engines; before and after transcripts of the S40 eval set in the devlog"]),
    ("S42", "E14", "M", "p1", "Long Replies: Spoken Summary & Voice Commands",
     "US-14.2", "As a user, I want Jarvis to give me the gist out loud, leave the detail on screen, and let me ask for more.",
     "F14.3", "Spoken length control",
     ["A per-assistant speaking limit (first paragraph, about 30 seconds, or everything); when a reply is cut, Jarvis ends with a natural cue (\"The rest is on screen\") and the unspoken part is marked",
      "\"Keep going\" carries on from where it stopped, \"read the code\" reads the last code block aloud in a code-friendly way, and \"stop\" and \"say that again\" work hands-free. They are recognised from the transcript on the device before any model call (tested)",
      "Speaking speed from 0.75x to 1.5x per assistant, applied by every engine that supports it, with a short pause between paragraphs",
      "Barge-in and the wake word keep working with all of the above (session controller tests)"]),
    ("S43", "E14", "M", "p1", "More Natural Voices: Groq Text-to-Speech & Voice Previews",
     "US-14.3", "As a user, I want a voice I enjoy listening to, chosen by hearing it first.",
     "F14.4", "Voices",
     ["A Groq text-to-speech engine, as an adapter and registry entry that passes the shared TTS contract suite, using the existing Groq connection's key; its models and voices are checked against Groq's current docs when built and listed in the voice picker",
      "The voice picker plays a short sample of any voice before it's saved, for every engine, with the sample counted in usage",
      "Time to first audio is tuned and measured for each server engine; Groq's appears in the usage dashboard and on the site's latency page",
      "The browser voice list puts the device's higher-quality voices (Natural, Enhanced or Premium) first and prefers them as the default",
      "If a server voice fails mid-reply, Jarvis says so once and finishes that reply in the browser voice (S27 retry rules kept)"]),

    # ---------------- E15: Daily driver and v0.2.0 (Wave 8) ----------------
    ("S44", "E15", "L", "p1", "Image & File Attachments",
     "US-15.1", "As a user, I want to show Jarvis a screenshot or a file and ask about it.",
     "F15.1", "Attachments",
     ["Paste, drop or pick images (PNG, JPEG or WebP up to 5 MB, downscaled in the browser) and text files (code, Markdown, CSV or JSON up to 200 KB); shown as chips in the composer and thumbnails in the message",
      "Images go only to vision-capable models, in each provider's own format, as part of the shared ChatModel contract; a model without vision says so before sending",
      "Where attachments are stored (R2 or D1) is recorded in an ADR; they belong to one user, are deleted with their conversation and are never served to anyone else (IDOR tests, mutation-checked)",
      "Text files are fenced as untrusted content in the prompt, like fetched web pages (S25)",
      "Attachments count towards rate limits and usage"]),
    ("S45", "E15", "M", "p2", "Conversation Library: Pin, Export & Search in Context",
     "US-15.2", "As a daily user, I want to find, organise and keep my conversations.",
     "F15.2", "Conversation library",
     ["Pin conversations to the top of the sidebar (migration); pins survive reloads and devices",
      "Search results show the matching snippet with the match highlighted, and opening one scrolls to that message; search is also available from the command palette",
      "Export a conversation as Markdown (code, diagrams and maths kept as source) or JSON",
      "Short automatic titles from the first exchange, which a rename overrides",
      "Every query is scoped to its user (tests), and it works at 360 px with axe"]),
    ("S46", "E15", "M", "p2", "Message Actions: Edit, Regenerate & Compare Models",
     "US-15.3", "As a user, I want to fix my question or try another model without starting over.",
     "F15.3", "Message actions",
     ["Edit a sent message and resend it; the later turns are replaced after a confirmation, and history stays consistent in D1",
      "Regenerate any reply, optionally with a different model or assistant; earlier versions are kept and switchable (1 of 2)",
      "Each action has a keyboard shortcut and a command palette entry, and works for Worker and browser-direct turns",
      "Usage records which model produced each version"]),
    ("S47", "E15", "M", "p1", "Release v0.2.0 & Site Refresh",
     "US-15.4", "As the owner, I want the second release documented, demonstrated and shown on the site.",
     "F15.4", "Release",
     ["`pnpm docs:screenshots` refreshes the screenshots and tour, now including highlighted code, a Mermaid diagram and maths in a reply",
      "A new demo clip of a spoken reply with code, with a transcript showing the natural spoken notes",
      "The latency page uses a real usage export if the owner provides one; otherwise it stays labelled as stand-in data",
      "Changelog generated, production deployed and checked live, `v0.2.0` tagged with a GitHub Release (no attribution lines) and the release linked from the site"]),
]


def build() -> dict:
    milestones = [{"title": t, "description": d} for t, _, d in WAVES]
    epics = []
    for eid, w, title, goal in EPICS:
        epics.append({
            "id": eid,
            "wave": WAVES[w][0],
            "wave_label": WAVES[w][1],
            "title": f"[EPIC {eid}] {title}",
            "goal": goal,
            "slices": [s[0] for s in SLICES if s[1] == eid],
        })
    wave_of = {eid: w for eid, w, _, _ in EPICS}
    slices = []
    for sid, eid, size, prio, title, usid, us, fid, feat, ac in SLICES:
        w = WAVE_OVERRIDE.get(sid, wave_of[eid])
        slices.append({
            "id": sid,
            "epic": eid,
            "milestone": WAVES[w][0],
            "wave_label": WAVES[w][1],
            "size_label": f"size:{size}",
            "priority_label": f"priority:{prio}",
            "title": f"[{sid}] {title}",
            "user_story_id": usid,
            "feature": f"{fid} {feat}",
            "user_story": us,
            "acceptance_criteria": ac,
            "dod": DOD_OVERRIDE.get(sid, DOD),
        })
    return {"milestones": milestones, "epics": epics, "slices": slices}


def roadmap_markdown(data: dict) -> str:
    out: list[str] = []
    for wave in data["milestones"]:
        out.append(f"## {wave['title']}\n\n_{wave['description']}_\n")
        for epic in data["epics"]:
            in_wave = [s for s in data["slices"] if s["epic"] == epic["id"] and s["milestone"] == wave["title"]]
            if not in_wave:
                continue
            heading = epic["title"].replace("[EPIC ", "Epic ").replace("]", ":")
            if epic["wave"] != wave["title"]:
                heading += " (continued)"
            out.append(f"### {heading}\n*Goal: {epic['goal']}*\n")
            last_us = None
            last_feat = None
            for s in in_wave:
                if s["user_story_id"] != last_us:
                    out.append(f"* **User Story {s['user_story_id']}:** {s['user_story']}")
                    last_us = s["user_story_id"]
                if s["feature"] != last_feat:
                    fid, fname = s["feature"].split(" ", 1)
                    out.append(f"  * **Feature {fid}:** {fname[0].upper() + fname[1:]}")
                    last_feat = s["feature"]
                size = s["size_label"].split(":")[1]
                prio = s["priority_label"].split(":")[1].upper()
                out.append(f"    * **{s['title'][1:].replace(']', ' —', 1)}** *(Size: {size}, Priority: {prio})*")
                for c in s["acceptance_criteria"]:
                    out.append(f"      - [ ] {c}")
            out.append("")
        out.append("---\n")
    return "\n".join(out)


def main() -> None:
    data = build()
    (ROOT / "scripts/github/slices.json").write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    roadmap = ROOT / "docs/PRODUCT_ROADMAP.md"
    text = roadmap.read_text(encoding="utf-8")
    start, end = "<!-- GENERATED:SLICES:START -->", "<!-- GENERATED:SLICES:END -->"
    a, b = text.index(start) + len(start), text.index(end)
    roadmap.write_text(text[:a] + "\n\n" + roadmap_markdown(data) + "\n" + text[b:], encoding="utf-8", newline="\n")
    print(f"Wrote {len(data['epics'])} epics and {len(data['slices'])} slices.")


if __name__ == "__main__":
    main()

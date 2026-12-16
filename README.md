<img src="assets/icon.svg" width="64" height="64" alt="">

# Jarvis

A voice-first AI assistant on Cloudflare's edge. Talk to it, and it answers out loud using the model **you** choose: OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama or any OpenAI-compatible API. Speech-to-text and text-to-speech are pluggable too (browser, OpenAI, Groq Whisper, Workers AI, ElevenLabs).

**Stack:** Cloudflare Workers · Hono · D1 (Drizzle) · Vite + React 19 · Better Auth · Workers AI

> Status: **Stage 0 — planning complete.** Implementation starts at S01.
>
> A public devlog site, generated from this repo's living docs (devlog, bugs and mitigations, plan, quality, engineering notes), ships in Wave 0 (epic E12, S30–S32).

## Plan & process

| Document | What it covers |
| :--- | :--- |
| [Product roadmap](docs/PRODUCT_ROADMAP.md) | Stages, waves, epics, user stories, features and all 35 slices |
| [Architecture](docs/ARCHITECTURE.md) | Ports & adapters, SOLID, provider registry, voice pipeline, data model, security |
| [Methodology](docs/METHODOLOGY.md) | The slice loop, DoR/DoD, branching, commits, wave close-out |
| [Devlog](docs/DEVLOG.md) | Living engineering journal |
| [Bugs & mitigations](docs/BUGS_AND_MITIGATIONS.md) | Living risk register and bug log |
| [Known gaps](docs/KNOWN_GAPS.md) | Deliberately deferred items |
| [ADRs](docs/adr/) | Architecture decisions |
| [GitHub setup](docs/GITHUB_PROJECT_SETUP.md) | Labels, milestones, issues and the `Jarvis delivery` board |

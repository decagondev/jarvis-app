<img src="assets/icon.svg" width="64" height="64" alt="">

# Jarvis

A voice-first AI assistant on Cloudflare's edge. Talk to it, and it answers out loud using the model **you** choose: OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama or any OpenAI-compatible API. Speech-to-text and text-to-speech are pluggable too (browser, OpenAI, Groq Whisper, Workers AI, ElevenLabs).

**Stack:** Cloudflare Workers · Hono · D1 (Drizzle) · Vite + React 19 · Better Auth · Workers AI

> Status: **Wave 5 (hardening and release) in progress.** Live at https://jarvis.tomtarpeydev.workers.dev. Devlog site: <https://jarvis-site.tomtarpeydev.workers.dev> ([how it is built](docs/SITE.md)).

## Keyboard shortcuts

Jarvis installs as an app (from the browser's install button) and works fully by keyboard. Everything you can say, you can also type or click. Press <kbd>?</kbd> in the app for this list.

| Keys | Action |
| :--- | :--- |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on a Mac) | Command palette: new conversation, switch assistant, any settings tab, theme, shortcuts |
| Hold <kbd>Space</kbd> (when not typing) | Talk |
| <kbd>Escape</kbd> | Stop listening, the reply, or the speech |
| <kbd>Alt</kbd> + <kbd>N</kbd> (<kbd>Option</kbd> + <kbd>N</kbd>) | New conversation |
| <kbd>Alt</kbd> + <kbd>A</kbd> (<kbd>Option</kbd> + <kbd>A</kbd>) | Switch assistant |
| <kbd>/</kbd> | Go to the message box |
| <kbd>Enter</kbd> / <kbd>Shift</kbd> + <kbd>Enter</kbd> | Send / new line |
| <kbd>?</kbd> | Show the shortcuts |

## Plan & process

| Document | What it covers |
| :--- | :--- |
| [Product roadmap](docs/PRODUCT_ROADMAP.md) | Stages, waves, epics, user stories, features and all 35 slices |
| [Architecture](docs/ARCHITECTURE.md) | Ports & adapters, SOLID, provider registry, voice pipeline, data model, security |
| [Methodology](docs/METHODOLOGY.md) | The slice loop, DoR/DoD, branching, commits, wave close-out |
| [Devlog](docs/DEVLOG.md) | Living engineering journal |
| [Bugs & mitigations](docs/BUGS_AND_MITIGATIONS.md) | Living risk register and bug log |
| [Testing strategy](docs/TESTING.md) | Each test layer, what it can and cannot see, and the bugs it caught |
| [Known gaps](docs/KNOWN_GAPS.md) | Deliberately deferred items |
| [ADRs](docs/adr/) | Architecture decisions |
| [Deployment](docs/DEPLOYMENT.md) | Deploy, smoke test, secrets, rollback |
| [GitHub setup](docs/GITHUB_PROJECT_SETUP.md) | Labels, milestones, issues and the `Jarvis delivery` board |

## Local development

Requires Node 24.15+ and pnpm (on Windows without a global pnpm, prefix commands with `corepack`, e.g. `corepack pnpm dev`).

```powershell
corepack pnpm install
corepack pnpm dev         # Vite + the Worker in workerd with a local D1, http://localhost:5173
corepack pnpm test        # Vitest (worker tests use an in-memory node:sqlite D1)
corepack pnpm typecheck   # app, worker and test projects
corepack pnpm build       # typecheck + production build into dist/
corepack pnpm site:dev    # the project site on http://localhost:4321, rebuilt on change (docs/SITE.md)
```

# System Architecture

## 1. Architectural Style: Modular Monolith, Ports & Adapters, on the Edge

Jarvis is **one Cloudflare Worker** that serves the Vite React SPA as static assets and the Hono API under `/api/*`. Code is organised by **domain module** (connections, models, chat, conversations, speech, assistants, tools, memory, usage), and inside each module by **ports and adapters** (hexagonal architecture):

- **Ports** are small TypeScript interfaces in `src/shared/ports/` that describe a capability (`ChatModel`, `SpeechToText`, `TextToSpeech`, `SecretVault`, …).
- **Adapters** implement a port for one vendor or technology (`OpenAICompatibleChatModel`, `AnthropicChatModel`, `WorkersAiSpeechToText`, `BrowserTextToSpeech`, …).
- **Services** (use cases) depend only on ports and receive adapters through injection.
- **Registries** map a configuration key (provider kind, engine id, tool name) to a factory, so new vendors are added by registration, not by editing `switch` statements.

```mermaid
flowchart TB
  accTitle: System overview
  accDescr: The browser app talks to one Cloudflare Worker over typed RPC and Server-Sent Events. The Worker serves the static app and the Hono API, whose modules use ports implemented by adapters, with D1 for storage and Workers AI for keyless speech.
  subgraph Browser["Browser · React 19 + TanStack Query"]
    UI["features: chat, voice, settings, assistants"]
    Voice["voice pipeline: recorder → VAD / wake word → STT → chat → chunker → TTS → queue"]
    Direct["browser-direct models: Ollama or a local server, called from the page"]
  end
  subgraph Worker["Cloudflare Worker · one deployment"]
    Assets["static assets: the SPA, VAD and wake-word models"]
    subgraph API["/api/* · Hono"]
      MW["middleware: db, auth, container, rate limit (all per request)"]
      Modules["modules: connections, models, chat, conversations, speech, assistants, usage"]
      Adapters["adapters: OpenAI-compatible, Anthropic, Ollama, ElevenLabs, Workers AI, vault"]
    end
  end
  D1[("D1 · SQLite")]
  AI["Workers AI binding"]
  Providers["model and speech providers"]
  UI -- "typed RPC + SSE over HTTPS" --> API
  Voice --> API
  Direct -.-> Local["Ollama / local server"]
  MW --> Modules --> Adapters
  Modules --> D1
  Adapters --> Providers
  Adapters --> AI
```

## 2. SOLID, Applied

| Principle | How Jarvis applies it | Where it is enforced |
| :--- | :--- | :--- |
| **S — Single Responsibility** | Routes only validate and translate HTTP ↔ service calls. Services hold use-case logic. Adapters only translate between our port and one vendor API. Pure helpers (`SentenceChunker`, `toSpeakable`, `voiceSession` reducer, SSE parser) have no I/O. | Code review checklist; file size kept small; pure helpers have unit tests with no mocks. |
| **O — Open/Closed** | `ProviderRegistry`, `SpeechEngineRegistry` and `ToolRegistry` take registrations. Adding Mistral, Deepgram or a new tool is a new adapter file + one `register()` line; routes, services and UI read capabilities from the registry. | Registry tests; the connection form and model picker render from preset metadata. |
| **L — Liskov Substitution** | Every `ChatModel` adapter passes the **same contract test suite** (streaming order, abort, error mapping, usage, tool calls). Same for STT and TTS adapters. A service never checks which adapter it has. | `src/worker/test-utils/contracts/*.contract.ts` run against each adapter (every provider kind) with an in-process fake HTTP server. |
| **I — Interface Segregation** | Capabilities are separate ports: `ChatModel`, `ModelCatalog`, `SpeechToText`, `TextToSpeech`, `ConnectionTester`. ElevenLabs implements only `TextToSpeech`; Anthropic implements `ChatModel` + `ModelCatalog`. Presets declare `capabilities: ('chat' \| 'models' \| 'stt' \| 'tts')[]`. | Type system: a registry lookup returns `ChatModel \| undefined` per capability, never a god object. |
| **D — Dependency Inversion** | Services depend on ports. A per-request `Container` (built in Hono middleware from `c.env`) wires adapters to ports. The client voice controller receives its engines through props/context, so tests inject fakes. | No `import` of an adapter from a service or a React feature component, enforced by the architecture test (`src/architecture.test.ts`) alongside the client/worker/shared boundaries. |

## 3. Core Ports (shared contracts)

```ts
// src/shared/ports/chat.ts
export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';
export interface ChatMessage { role: ChatRole; content: string; toolCallId?: string; toolCalls?: ToolCall[] }
export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  system?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: ToolSpec[];
}
export type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'done'; finishReason: 'stop' | 'length' | 'tool_calls' | 'aborted' }
  | { type: 'error'; error: ProviderError };
export interface ChatModel {
  stream(req: ChatRequest, signal: AbortSignal): AsyncIterable<ChatEvent>;
}

// src/shared/ports/models.ts
export interface ModelInfo { id: string; label: string; contextWindow?: number; supportsTools?: boolean; supportsVision?: boolean; pricing?: { inputPerMTok: number; outputPerMTok: number } }
export interface ModelCatalog { list(signal: AbortSignal): Promise<ModelInfo[]> }

// src/shared/ports/speech.ts
export interface SpeechToText {
  transcribe(audio: Blob | ArrayBuffer, opts: { language?: string; mimeType: string }, signal: AbortSignal): Promise<{ text: string; language?: string; durationSec?: number }>;
}
export interface TextToSpeech {
  voices(): Promise<VoiceInfo[]>;
  synthesize(text: string, opts: { voice: string; speed?: number; format?: 'mp3' | 'opus' | 'wav' }, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
}

// src/shared/ports/vault.ts
// `context` (e.g. `provider_connections:<userId>:<id>`) is bound as AES-GCM additional data, so a sealed
// value copied to another row will not open.
export interface SecretVault {
  seal(plaintext: string, context: string): Promise<SealedSecret>;
  open(sealed: SealedSecret, context: string): Promise<string>;
}

// src/shared/ports/connection-tester.ts
export type ConnectionTestResult =
  | { status: 'ok'; latencyMs: number } | { status: 'auth_error'; message: string }
  | { status: 'upstream_error'; message: string; httpStatus: number } | { status: 'network_error'; message: string };
export interface ConnectionTester { test(signal: AbortSignal): Promise<ConnectionTestResult> }

// src/shared/ports/context.ts (S11)
export interface ContextBudget { contextWindowTokens: number; reserveTokens: number }
export interface ContextStrategy { select(history: ChatMessage[], budget: ContextBudget): ChatMessage[] }
// First strategy: recentMessagesStrategy (src/shared/chat/context.ts) keeps the newest messages that fit.

// src/shared/ports/tools.ts
export interface Tool<A = unknown, R = unknown> {
  name: string; description: string; parameters: ZodSchema<A>; runsOn: 'server' | 'client';
  execute(ctx: ToolContext, args: A): Promise<R>;
}
```

Client-only ports live in `src/client/voice/ports.ts`: `AudioRecorder`, `VoiceActivityDetector`, `WakeWordDetector`, `AudioPlayer`, plus client implementations of `SpeechToText`/`TextToSpeech`.

Since S13, the client's `SpeechToTextEngine` is session-shaped: `start(opts, handlers)` returns `stop()` and `abort()`, with interim and final results passed to the handlers. This shape fits streaming recognisers like the Web Speech API. A server engine fits too: it records while the session is open and posts the audio when it stops. `main.tsx` creates the engines and passes them to features through `VoiceEnginesProvider`. The architecture test fails if a feature imports an engine.

## 4. Provider Registry & Presets

```ts
// src/worker/providers/registry.ts
export interface ProviderPreset {
  kind: 'openai' | 'anthropic' | 'openrouter' | 'groq' | 'xai' | 'ollama' | 'custom' | 'elevenlabs' | 'workers-ai';
  label: string;
  defaultBaseUrl?: string;
  auth: 'bearer' | 'x-api-key' | 'xi-api-key' | 'none' | 'binding';
  keyRequired: boolean;
  transports: ('server' | 'browser')[];
  capabilities: ('chat' | 'models' | 'stt' | 'tts')[];
  create(conn: ResolvedConnection, deps: AdapterDeps): Partial<{ chat: ChatModel; models: ModelCatalog; stt: SpeechToText; tts: TextToSpeech }>;
}
```

| Kind | Base URL | Auth header | Adapter family |
| :--- | :--- | :--- | :--- |
| `openai` | `https://api.openai.com/v1` | `Authorization: Bearer` | OpenAI-compatible |
| `anthropic` | `https://api.anthropic.com/v1` | `x-api-key` + `anthropic-version` | Anthropic Messages |
| `openrouter` | `https://openrouter.ai/api/v1` | `Authorization: Bearer` (+ `HTTP-Referer`, `X-Title`) | OpenAI-compatible |
| `groq` | `https://api.groq.com/openai/v1` | `Authorization: Bearer` | OpenAI-compatible |
| `xai` | `https://api.x.ai/v1` | `Authorization: Bearer` | OpenAI-compatible |
| `ollama` | `http://localhost:11434/v1` (browser) or tunnel URL (server) | none / optional bearer | OpenAI-compatible + `/api/tags` for models |
| `custom` | user supplied | bearer and/or extra headers (sealed) | OpenAI-compatible |

Quirks live in the registry, not in branches: OpenRouter's connection test calls `/key` (its model list needs no key) and sends `HTTP-Referer`/`X-Title`; Anthropic sends `anthropic-version`. Hosted presets have a fixed base URL; `ollama` (server transport) and `custom` require one, and every server-side base URL passes `checkServerBaseUrl` (`src/shared/net/base-url.ts`) when saved and again before each outbound call.
| `elevenlabs` | `https://api.elevenlabs.io/v1` | `xi-api-key` | ElevenLabs TTS |
| `workers-ai` | binding `env.AI` | none | Workers AI |

The **OpenAI-compatible family** is one adapter parameterised by preset (base URL, headers, quirks such as `stream_options.include_usage`). This keeps five providers on one well-tested code path; quirks live in the preset, not in `if (kind === …)` branches.

## 5. Streaming Chat Flow

```mermaid
sequenceDiagram
  accTitle: Streaming chat flow
  accDescr: The browser posts a turn; the Worker records it, loads history, opens the key in memory and streams the provider's reply back as Server-Sent Events, then saves the reply even if the browser has gone.
  autonumber
  participant B as Browser
  participant W as Worker (/api/chat)
  participant D as D1
  participant P as Provider
  B->>W: POST /api/chat { conversationId?, content }
  W->>D: find or create the conversation, save the user message
  W->>D: load history (ContextStrategy trims to the window)
  Note over W: open the key in memory, register waitUntil
  W->>P: stream request (tied to the client's connection)
  W-->>B: event: meta (conversation id, model)
  loop each token
    P-->>W: delta
    W-->>B: event: delta
  end
  P-->>W: usage, finish
  W-->>B: event: usage, event: done
  W->>D: save the reply (partial if stopped)
  opt Stop or barge-in
    B--xW: close the stream
    W--xP: abort the upstream request
  end
```

1. Client `POST /api/chat` `{ conversationId?, content }` (or `{ conversationId, regenerate: true }`) and reads SSE. The server owns history: the browser never sends earlier turns. A new conversation is created on the first turn (auto-titled) and its id comes back in the `meta` event; the client moves to `/c/:id` without remounting the stream. (`assistantId` arrives with assistants in S20.)
2. `chat` route validates (Zod) → `ChatService.run()`.
3. Service loads the assistant, resolves the connection (vault `open()` happens here, in memory only), loads history through `ContextStrategy` (trim to the model's context window), injects relevant memories, builds `ChatRequest`.
4. `container.chatModelFor(connection).stream(req, signal)` yields `ChatEvent`s; the route writes each as an SSE `event:`/`data:` frame.
5. On `tool_call`, the service executes server tools (or emits a `client_tool` event for client tools and waits for the result post), appends results, and continues the loop (max N iterations).
6. On `done`/abort/error, the assistant message is saved (`partial` when stopped, cut off or failed with text; nothing when no text arrived), and later the `usage_events` row with it. `waitUntil` is registered **before** streaming starts so a client disconnect cannot end the invocation before the save (BUG-016).
7. Client abort (Stop button, barge-in) closes the SSE; the Worker sees `c.req.raw.signal` abort and cancels the upstream fetch.

Browser-direct connections (Ollama on localhost, a local OpenAI-compatible server; S12) run steps 3–4 in the browser with the same adapters the Worker uses, which live in `src/shared/llm/` because they only need `fetch`. The page calls `POST /api/conversations/turns` (the server records the message and returns stored history), calls the model, then posts the reply to `POST /api/conversations/:id/messages`. `useTurnStream` picks the path per turn from the connection's `transport`; both yield the same events, so `useChat` does not know the difference. Setup for users: `docs/OLLAMA.md`.

## 6. Voice Pipeline (client)

```mermaid
stateDiagram-v2
  accTitle: Voice session states
  accDescr: Jarvis waits idle, listens after a wake word or push-to-talk, transcribes, thinks and speaks. When the reply ends it goes back to idle, or keeps listening in hands-free mode; speaking over Jarvis interrupts it and it listens again. Escape or an error returns to idle from any state.
  direction TB
  [*] --> idle
  idle --> listening: wake word or push-to-talk
  listening --> transcribing: speech ends
  transcribing --> thinking: transcript ready
  thinking --> speaking: first sentence
  speaking --> idle: reply done
  speaking --> listening: hands-free or barge-in
```

- `voiceSession` is a **pure reducer** (`(state, event) => state`) so every transition is unit tested without audio.
- `VoiceSessionController` reacts to state changes and drives the injected ports (recorder, VAD, STT, chat client, chunker, TTS, queue).
- **Latency strategy:** stream chat tokens → `SentenceChunker` emits the first sentence early → TTS for sentence 1 starts while the model is still writing → `SpeechQueue` pre-fetches sentence N+1 while N plays → gapless Web Audio playback.
- **Engine choice per assistant:** STT and TTS each pick `browser` (free, varies by browser), `server` (Worker proxies to OpenAI/Groq/ElevenLabs/Workers AI with the user's key) or `direct` (a custom/local endpoint called from the browser).

## 7. Data Model (D1, Drizzle)

All ids are TEXT nanoids; timestamps are integer ms; every user-owned table has `user_id` with `ON DELETE CASCADE` and every query is scoped by it.

| Table | Key columns |
| :--- | :--- |
| `user`, `session`, `account`, `verification` | Better Auth tables |
| `user_settings` | `user_id` PK, `theme`, `default_connection_id` (FK, `ON DELETE SET NULL`), `default_model_id`; later `default_assistant_id`, `push_to_talk_key`, `captions` |
| `provider_connections` | `id`, `user_id`, `kind`, `label`, `base_url`, `transport` (`server`/`browser`), `key_ciphertext`, `key_iv`, `key_version`, `key_hint` (last 4), `extra_headers` (JSON, sealed if secret), `created_at`, `updated_at` |
| `models` | `connection_id`, `model_id`, `label`, `context_window`, `supports_tools`, `supports_vision`, `pricing_json`, `fetched_at` (PK `connection_id, model_id`) |
| `assistants` | `id`, `user_id`, `name`, `system_prompt`, `chat_connection_id`, `model_id`, `temperature`, `stt_engine`, `stt_connection_id`, `stt_language`, `tts_engine`, `tts_connection_id`, `voice_id`, `voice_speed`, `wake_word_enabled`, `tools_json`, `fallback_json` |
| `conversations` | `id`, `user_id`, `assistant_id`, `title`, `created_at`, `updated_at` |
| `messages` | `id`, `conversation_id`, `role`, `content`, `tool_calls_json`, `partial`, `provider_kind`, `model_id`, `input_tokens`, `output_tokens`, `ttft_ms`, `created_at` (order by `created_at`, `rowid`) |
| `memories` | `id`, `user_id`, `assistant_id` (nullable = global), `content`, `source_message_id`, `created_at` |
| `usage_events` | `id`, `user_id`, `conversation_id`, `kind` (`chat`/`stt`/`tts`), `provider_kind`, `model_id`, `units_in`, `units_out`, `latency_ms`, `ttft_ms`, `first_audio_ms`, `cost_estimate_usd`, `created_at` |

## 8. Security Model

- **Secrets:** API keys sealed with AES-256-GCM (WebCrypto) under `VAULT_KEY` (Worker secret, 32 random bytes, base64). Random IV per seal; the owner and row are bound as additional authenticated data. `key_version` supports rotation. Plaintext keys exist only in Worker memory for the duration of a request and are never logged or returned; responses carry `key_hint` only. See ADR-0003.
- **SSRF:** server-transport base URLs must be `https:` and must not resolve to private, loopback, link-local or metadata ranges; redirects are not followed to such hosts. Local endpoints must use the `browser` transport. See ADR-0005.
- **Auth:** Better Auth per request; `requireUser` on every non-public route; route-table test asserts coverage. Ownership checks on every id (`WHERE id = ? AND user_id = ?`).
- **Abuse/cost:** per-user rate limits on chat/STT/TTS; request size limits on audio and text; max tool-loop iterations.
- **Privacy:** wake word and VAD run on-device; audio is only uploaded for server STT after speech is detected; audio is never stored.
- **Headers:** strict CSP (connect-src includes the user's browser-direct origins at runtime via a permissive-but-explicit list), `Permissions-Policy: microphone=(self)`.

## 9. Directory Layout

```text
src/
  shared/                     # isomorphic: no DOM, no Workers globals
    ports/                    # ChatModel, ModelCatalog, SpeechToText, TextToSpeech, SecretVault, Tool …
    streaming/                # SSE encoder/decoder, OpenAI-compatible stream parser
    speech/                   # SentenceChunker, toSpeakable
    validators/               # Zod schemas shared by routes and forms
    errors.ts                 # ProviderError taxonomy
  worker/
    index.ts                  # Hono app, route chaining, export type AppType
    container.ts              # per-request DI container
    middleware/               # db, auth, container, rateLimit, requestId
    providers/                # registry.ts, presets/*.ts
    adapters/                 # openai-compatible/, anthropic/, ollama/, elevenlabs/, workers-ai/, vault/
    modules/                  # connections/, models/, chat/, conversations/, speech/, assistants/, tools/, memory/, usage/
      <module>/<module>.routes.ts | .service.ts | .repo.ts | *.test.ts
    db/schema.ts
    test-utils/               # node:sqlite D1 harness, contracts/ (shared adapter contract suites + fake HTTP server)
  client/
    lib/api.ts                # hc<AppType>, SSE client
    voice/                    # ports.ts, engines/ (browser, server, direct), session.ts (reducer), controller.ts, queue.ts, vad/, wakeword/
    features/                 # chat/, voice-stage/, conversations/, settings/, assistants/, memory/, usage/
    components/               # design-system primitives
```

## 10. Testing Strategy (summary)

| Layer | Tooling | What it proves |
| :--- | :--- | :--- |
| Pure unit | Vitest | Reducer transitions, chunker, SSE parser, vault seal/open, cost maths |
| Adapter contract | Vitest + fake HTTP server (recorded fixtures) | Every adapter satisfies its port identically (Liskov) |
| API integration | Vitest + `node:sqlite` D1 harness + Hono `app.request` | Auth, ownership, validation, SSE framing, error mapping |
| Component | Testing Library + axe | Forms, pickers, orb states, accessibility |
| Runtime smoke | `wrangler dev` / live URL scripts | Real Workers runtime, D1, Workers AI binding |
| Real browser | `pnpm app:audit` (Chrome via playwright-core, local workerd + D1, or `--url` for a deployment) | axe with real colour contrast, phone width, keyboard flows, secrets never rendered |
| Manual voice check | Real browser, mic, speakers | Echo, latency, barge-in feel — recorded in the devlog |

| Architecture | Vitest (`src/architecture.test.ts`) | Layer boundaries: client imports only types from the Worker, shared imports neither side, the Worker never imports client code |
| Schema drift | Vitest (`src/worker/db/migrations.test.ts`) | Migrations apply cleanly and produce exactly the tables, columns and NOT NULLs the Drizzle schema declares |

`pnpm eval:gate` = Biome lint/format + typecheck + all automated layers (a skipped or todo test fails the gate) + production build. CI runs it on every PR and on main as the required `eval-gate` check.

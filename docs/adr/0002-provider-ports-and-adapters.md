# ADR-0002: Ports & Adapters with Registries for LLM Providers and Speech Engines

- **Status:** Accepted
- **Date:** 2026-12-15

## Context
Jarvis must support OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama and custom APIs for chat, and several STT/TTS engines, with more to come. Hard-coding vendors in routes would make every addition a risky cross-cutting change.

## Decision
- Define small capability ports in `src/shared/ports/` (`ChatModel`, `ModelCatalog`, `SpeechToText`, `TextToSpeech`, `ConnectionTester`, `Tool`).
- Implement one adapter per API family. A single `OpenAICompatibleChatModel` serves OpenAI, OpenRouter, Groq, xAI, Ollama (`/v1`) and custom endpoints, parameterised by a **preset** (base URL, auth style, headers, quirks). Anthropic has its own adapter.
- A `ProviderRegistry` maps `kind → preset` (including declared capabilities and supported transports) and an adapter factory. `SpeechEngineRegistry` and `ToolRegistry` follow the same pattern.
- Services receive adapters through a per-request DI container; they never import adapters.
- Each port ships a reusable **contract test suite** that every adapter must pass.

## Consequences
- **Positive:** Adding a provider is an adapter (or just a preset) plus one registration; UI renders from preset metadata; Liskov substitution is tested, not assumed.
- **Negative:** The normalised `ChatEvent` is a lowest common denominator; provider-specific features (e.g. Anthropic prompt caching, reasoning output) need explicit optional fields added to the contract.

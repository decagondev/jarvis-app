// Vendor adapters implementing the ports in src/shared/ports (OpenAI-compatible, Anthropic, Workers AI,
// ElevenLabs, the AES-GCM vault, ...). Wired through registries and the per-request container; services
// never import adapters directly (docs/ARCHITECTURE.md §2).
export {};

# ADR-0005: Ollama and Local Endpoints via Browser-Direct Transport, with an SSRF Guard on the Server

- **Status:** Accepted
- **Date:** 2026-12-15

## Context
Ollama usually runs on the user's own machine at `http://localhost:11434`. A Cloudflare Worker cannot reach it. Letting the Worker call any user-supplied URL also opens server-side request forgery.

## Decision
- Every connection has a `transport`: `server` or `browser`.
- `browser` transport: the client calls the endpoint directly using the shared OpenAI-compatible stream parser. Requires `OLLAMA_ORIGINS` to include the app origin. Browsers treat `localhost` as a secure context, so an `https:` app may call `http://localhost`.
- `server` transport: the URL must be `https:`, must not be `localhost` or an IP literal in private, loopback, link-local or cloud-metadata ranges, and redirects are not followed to such hosts. A Cloudflare Tunnel is the documented way to expose Ollama for server transport.
- Turns made with browser transport are still persisted through the API.

## Consequences
- **Positive:** Local models work with no tunnel; the Worker cannot be used to probe internal networks.
- **Negative:** Browser-direct turns cannot use server-side tools without a round trip; DNS-rebinding style attacks are only partly covered because Workers cannot resolve DNS before fetch — accepted, since Workers egress is already isolated from private networks.

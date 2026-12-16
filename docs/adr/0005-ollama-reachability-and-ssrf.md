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
- Implementation (S07): `checkServerBaseUrl` runs when a URL is saved and again before every outbound call. It rejects non-`https`, embedded credentials, query strings, `localhost` and local suffixes (`.local`, `.internal`, …), single-label hosts, private/reserved IPv4 in any notation the URL parser normalises (decimal, hex, short forms) and every IPv6 literal outside global unicast (including IPv4-mapped). Test calls use `redirect: "manual"`, so a redirect is reported, never followed.
- Local development override: `ALLOW_PRIVATE_BASE_URLS=true` lets `http:` and private hosts through, and is honoured only when `BETTER_AUTH_URL` is on `localhost`, so a stray production variable cannot open the guard. Even with the override, link-local addresses (`169.254.0.0/16`, including cloud metadata, and `fe80::/10`) and `0.0.0.0`/`::` are always refused (S09).
- Implementation (S12): Ollama and custom presets offer both transports. A `browser` connection stores no key and no headers (the browser could not open sealed ones). Its URL is checked by `checkBrowserBaseUrl` (http or https, no credentials), not the SSRF guard, because the Worker never calls it: `resolve()` refuses any browser row before an outbound call, so test, models and chat return 400 (mutation-checked with a public URL, where the SSRF guard alone would not stop it). The page uses the same shared adapters the Worker uses (`src/shared/llm/`: stream start, OpenAI-compatible chat, OpenAI-compatible and Ollama catalogs). Turns go `POST /api/conversations/turns` (record the message, return stored history) → model call from the page → `POST /api/conversations/:id/messages` (save the reply, `keepalive` for small bodies).

## Consequences
- **Positive:** Local models work with no tunnel; the Worker cannot be used to probe internal networks.
- **Negative:** Browser-direct turns cannot use server-side tools without a round trip; DNS-rebinding style attacks are only partly covered because Workers cannot resolve DNS before fetch — accepted, since Workers egress is already isolated from private networks.

# ADR-0001: Single Cloudflare Worker with Hono, D1 and Vite React

- **Status:** Accepted
- **Date:** 2026-12-15

## Context
Jarvis needs a fast, cheap, TypeScript-native stack that can stream LLM output and proxy speech APIs without running servers or managing CORS between a separate frontend and backend. The same stack has already been proven on the Superboard project.

## Decision
Use `@cloudflare/vite-plugin` with React 19 for the SPA, Hono with RPC (`hc<AppType>`) for `/api/*`, Cloudflare D1 with Drizzle ORM for persistence and Better Auth for accounts, all deployed as one Worker. Workers AI is bound as `AI` for keyless speech engines.

## Consequences
- **Positive:** One deploy, end-to-end types, edge-served assets, streaming responses are native, generous free tier, local dev in the real Workers runtime.
- **Negative:** Request-scoped construction of DB/auth/adapters is mandatory (RISK-01); Workers cannot reach a user's `localhost` (see ADR-0005); CPU and subrequest limits must be respected in tool loops (RISK-08).

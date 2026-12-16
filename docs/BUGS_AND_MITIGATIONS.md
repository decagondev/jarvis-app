# Living Bugs, Risks & Mitigations Register

Track both **proactive architectural mitigations** (known Cloudflare, provider, browser-audio and security pitfalls) and **active/resolved bugs** found during development. Update this at the end of every slice.

## Severity Rubric

| Level | Definition | Target Action |
| :--- | :--- | :--- |
| **P0 — Critical** | Key leak, auth bypass, data loss, production outage | Fix immediately; block all feature work |
| **P1 — High** | Core workflow broken (cannot chat, cannot speak/listen) | Fix within the current slice/session |
| **P2 — Medium** | Non-blocking UX glitch or edge-case error | Schedule in the current wave |
| **P3 — Low** | Cosmetic issue or minor polish | Backlog / wave polish |

---

## 1. Proactive Risks & Mitigations

| ID | Area | Risk / Pitfall | Mitigation Strategy | Status |
| :--- | :--- | :--- | :--- | :--- |
| **RISK-01** | Cloudflare Workers | Creating Drizzle, Better Auth, the vault or adapters at module scope breaks `env` access and leaks state between requests. | Build everything per request in Hono middleware (`db`, `auth`, `container`) and read via `c.get()`. Lint/review rule. | Planned (S01, S04) |
| **RISK-02** | Secrets | A decrypted provider key is returned in an API response, logged, or stored in plaintext. | AES-256-GCM vault with `VAULT_KEY` secret (ADR-0003); responses carry `key_hint` only; serializer allow-list; test asserts no `sk-`/ciphertext in any connection response (mutation-checked). | Planned (S06) |
| **RISK-03** | Secrets | Losing or leaking `VAULT_KEY` makes every key unreadable or exposed. | Key stored only as a Worker secret and in the owner's password manager; `key_version` column + `pnpm vault:rotate` re-encryption. | Planned (S06, S27) |
| **RISK-04** | SSRF | A user-supplied base URL (custom, Ollama via server) makes the Worker call internal or metadata addresses. | Server transport requires `https:`; host must not be an IP in private/loopback/link-local ranges or `localhost`; no redirects to such hosts; local endpoints must use the browser transport (ADR-0005). Mutation-checked tests. | Planned (S07) |
| **RISK-05** | Ollama | The Worker cannot reach `http://localhost:11434`; the browser blocks calls without CORS and blocks `http:` from an `https:` page except to `localhost`. | Browser-direct transport; docs for `OLLAMA_ORIGINS`; `localhost`/`127.0.0.1` are treated as secure contexts by browsers; tunnel URL option for server transport. | Planned (S12) |
| **RISK-06** | Provider drift | Providers differ in streaming format, usage reporting, tool-call shape and error bodies; an API change silently breaks one. | Normalised `ChatEvent` contract; one shared contract suite run against every adapter with recorded fixtures; typed `ProviderError` mapping; quirks in presets. | Planned (S09, S10) |
| **RISK-07** | Streaming | SSE through the Worker buffers, or an abandoned client keeps the upstream request (and its cost) running. | Use `streamSSE`/`TransformStream` without buffering; tie the upstream fetch to `c.req.raw.signal`; test abort propagation. | Planned (S09) |
| **RISK-08** | Workers limits | Long voice turns or tool loops hit CPU/subrequest limits; audio uploads exceed request size. | Streaming keeps CPU low (wall time is not CPU); cap tool iterations; cap audio size/duration and text length; document limits. | Planned (S09, S14, S23) |
| **RISK-09** | Browser audio | Web Speech API support varies (Firefox lacks recognition; Safari quirks); autoplay policy blocks audio until a user gesture. | Capability detection with server fallback; unlock the `AudioContext` on the first user gesture; show clear reasons when voice is unavailable. | Planned (S13, S15) |
| **RISK-10** | Echo / self-interruption | Jarvis hears its own TTS through the speakers and transcribes or barges in on itself. | `echoCancellation`/`noiseSuppression` constraints; mute capture while speaking unless barge-in is on; minimum speech duration and VAD threshold for barge-in. | Planned (S19, S20) |
| **RISK-11** | Latency | Waiting for the full reply before TTS makes the assistant feel slow. | Sentence chunking + pipelined TTS + pre-fetch; measure TTFT and time-to-first-audio on every turn; target < 1.5 s with fast models. | Planned (S17) |
| **RISK-12** | Privacy | Always-on listening uploads audio the user did not intend to send. | Wake word and VAD on-device; nothing uploaded before speech/wake detection; visible mic-armed indicator; test asserts no network calls while armed. | Planned (S19, S21) |
| **RISK-13** | Cost / abuse | A leaked session or a loop burns the user's provider credits. | Per-user rate limits, max tokens, max tool iterations, usage dashboard, optional sign-up gate. | Planned (S04, S26, S27) |
| **RISK-14** | Multi-tenancy | A user guesses another user's connection, assistant or conversation id (IDOR). | Every query scoped by `user_id`; route-table test that guarded routes reject anonymous callers; IDOR tests per module (mutation-checked). | Planned (S04, S06, S11) |
| **RISK-15** | Hono RPC types | Splitting routes carelessly collapses `hc<AppType>` inference to `any`. | Chain route methods and export `typeof routes`; `pnpm typecheck` in CI. | Planned (S01) |
| **RISK-16** | Prompt injection via tools | Fetched web content instructs the model to call tools or reveal memories. | Tool results wrapped and labelled as untrusted data; sensitive tools need confirmation; per-assistant tool allow-list; no tool can read secrets. | Planned (S23, S25) |
| **RISK-17** | Wake word CPU/battery | Continuous ONNX inference drains laptop batteries. | Run in an AudioWorklet/Web Worker at 16 kHz, measure CPU, pause when the tab is hidden, opt-in only. | Planned (S21) |

---

## 2. Active Bug Log

*(Add bugs here as they are found and link their GitHub issue or slice.)*

| Bug ID | GitHub Issue | Severity | Area | Summary | Root Cause | Mitigation / Fix | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| — | — | — | — | No bugs logged yet. | — | — | — |

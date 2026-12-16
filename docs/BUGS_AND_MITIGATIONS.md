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
| **RISK-01** | Cloudflare Workers | Creating Drizzle, Better Auth, the vault or adapters at module scope breaks `env` access and leaks state between requests. | Build everything per request in Hono middleware (`db`, `auth`, `container`) and read via `c.get()`. Lint/review rule. | Mitigated for the DB (S01: `dbMiddleware` + per-request isolation test); auth/vault/container in S04, S06 |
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
| **RISK-13** | Cost / abuse | A leaked session or a loop burns the user's provider credits. | Per-user rate limits, max tokens, max tool iterations, usage dashboard, optional sign-up gate. | Sign-up gate done (S04: `SIGNUP_OPEN=false` returns 403 `SIGNUP_CLOSED` before anything is written; mutation-checked). Rest planned (S26, S27) |
| **RISK-14** | Multi-tenancy | A user guesses another user's connection, assistant or conversation id (IDOR). | Every query scoped by `user_id`; route-table test that guarded routes reject anonymous callers; IDOR tests per module (mutation-checked). | Mitigated for S04: default-deny guard with an allow-list of public paths and a route-table test over every registered route; `/api/settings` scoped by the session user (ownership test, mutation-checked). Repeat per module (S06, S11). |
| **RISK-15** | Hono RPC types | Splitting routes carelessly collapses `hc<AppType>` inference to `any`. | Chain route methods and export `typeof routes`; `pnpm typecheck` in CI. | Mitigated (S01: routes chained; verified that a misspelled route in the client is a compile error) |
| **RISK-16** | Prompt injection via tools | Fetched web content instructs the model to call tools or reveal memories. | Tool results wrapped and labelled as untrusted data; sensitive tools need confirmation; per-assistant tool allow-list; no tool can read secrets. | Planned (S23, S25) |
| **RISK-18** | Toolchain drift | Fresh installs pick up new majors (TypeScript 7, Vite 8, Vitest 5, Hono 5, Cloudflare Vite plugin 2) whose config or behaviour differs from the proven Superboard setup. | Lockfile committed; deliberate pins where a major is not yet adopted (vite-plugin `^1.72.2`, BUG-001); upgrades go through their own `chore/` PR with the eval gate. | Monitored (S01) |
| **RISK-19** | Local Node version | jsdom 31 asks for Node `^24.15.0`; this machine has 24.14.0. Tests pass today but may break on a jsdom patch. | Update local Node to ≥ 24.15 (CI pins its own version in S02). | Open |
| **RISK-20** | Auth / account takeover | Email addresses are not verified, so anyone can sign up with an address they do not own. Harmless today (accounts are isolated, there are no invites), but it matters if sharing or email features arrive. | Close sign-up with `SIGNUP_OPEN=false` once the owner has an account; add email verification before any feature that trusts an email address. Listed in KNOWN_GAPS. | Accepted (S04) |
| **RISK-17** | Wake word CPU/battery | Continuous ONNX inference drains laptop batteries. | Run in an AudioWorklet/Web Worker at 16 kHz, measure CPU, pause when the tab is hidden, opt-in only. | Planned (S21) |

---

## 2. Active Bug Log

*(Add bugs here as they are found and link their GitHub issue or slice.)*

| Bug ID | GitHub Issue | Severity | Area | Summary | Root Cause | Mitigation / Fix | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BUG-001** | #12 (S01) | P1 | Tooling / Vite | `vite build` failed: `Found wrangler.jsonc but no cloudflare.config.ts`. | `@cloudflare/vite-plugin` 2.0 (installed as latest) no longer reads Wrangler config files and expects the new `cf/config` format. | Pinned `@cloudflare/vite-plugin@^1.72.2` (maintained, supports Vite 8 and Wrangler ≥ 4.171), keeping `wrangler.jsonc` as the single source that Wrangler's D1 migrations and deploy also read. Adopting `cloudflare.config.ts` is a later, deliberate upgrade. | Resolved |
| **BUG-002** | #12 (S01) | P2 | Tooling / pnpm | `pnpm build` failed with `'pnpm' is not recognized` when a script called `pnpm typecheck`. | On this machine pnpm runs through `corepack pnpm` (corepack is not enabled globally), so nested `pnpm` calls in scripts are not on PATH. | Scripts call nested scripts with `npm run --silent …`, which ships with Node everywhere. Optional: `corepack enable` from an admin shell puts `pnpm` on PATH. | Resolved |
| **BUG-003** | #12 (S01) | P2 | Tooling / TypeScript | `tsc -b` failed with TS6307 (`File … is not listed within the file list of project`). | With composite project references, the client's type-only import of the Worker's `AppType` pulls worker files into the app project. | `pnpm typecheck` checks the app, worker and node/test projects separately with `tsc -p`; `tsconfig.json` stays as the editor entry point. | Resolved |
| **BUG-004** | #12 (S01) | P3 | Process / mutation checks | A mutation check ended with `git checkout` failing to restore the mutated file, because new files are untracked until the first commit. | Restoring with `git checkout` assumes the file is tracked. | Restored from the backup taken before mutating. Rule: back up (or commit) before a mutation check and restore from the backup. | Resolved |
| **BUG-005** | #13 (S02) | P2 | Tooling / lint | ESLint crashed: `typescript-eslint does not support TS 7.0`. | typescript-eslint depends on the TypeScript JS API, which TypeScript 7 (the native compiler) does not yet provide. | Switched to Biome (no TypeScript dependency) for lint and format. Biome cannot allow type-only imports from a restricted path, so layer boundaries are enforced by an architecture test that parses imports, plus `verbatimModuleSyntax`. Both checks mutation-tested. | Resolved |
| **BUG-006** | #13 (S02) | P2 | Tooling / line endings | Biome would fail on a fresh Windows clone. | Git's `core.autocrlf` checks files out with CRLF; Biome formats with LF. | Added `.gitattributes` (`* text=auto eol=lf`) so the working tree is LF on every OS. | Resolved |
| **BUG-007** | #16 (S05) | P2 | Client / accessibility | Arrow-key navigation between settings tabs lost keyboard focus. | The shell's error boundary was keyed by the full path, so each tab change (a URL change) remounted the settings page and destroyed the focused tab button. | Keyed the boundary by the top-level section (`/settings`), so tab changes keep the page mounted; a test asserts focus follows the selected tab (mutation-checked). | Resolved |
| **BUG-008** | #44 (S30) | P2 | Site / dev server | Serving `site-dist` from a forward-slash path (`C:/…/site`) returned 404 for every page. | The traversal guard compared the resolved file path (back slashes on Windows) with the output folder as given (forward slashes), so `startsWith` never matched. | Resolve the output folder before comparing; test with a forward-slash folder (mutation-checked). | Resolved |
| **BUG-009** | #44 (S30) | P3 | Site / navigation | ADR pages marked both Architecture and Decisions as the current page. | Any nav path that prefixed the page path was marked current, and `/engineering/` prefixes `/engineering/decisions/`. | Only the longest matching nav path is current; a test asserts at most one current link per page (mutation-checked). | Resolved |

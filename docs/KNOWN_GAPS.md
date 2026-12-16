# Known Gaps

Things deliberately deferred or accepted. Each links to the risk or decision that explains it.

| Gap | Why it is accepted for now | Revisit |
| :--- | :--- | :--- |
| The Worker can decrypt every stored key | Self-hosted personal assistant; see ADR-0003 | If Jarvis becomes multi-tenant SaaS |
| DNS rebinding is only partly covered by the SSRF guard | Workers egress cannot reach private networks; see ADR-0005 | If a non-Cloudflare runtime is added |
| Memory recall is keyword-based in v0.1.0 | Keeps D1-only; Vectorize is a backlog item | After S24 usage data |
| No realtime speech-to-speech model | Chunked pipeline meets the latency target; see ADR-0004 | Post v0.1.0 backlog |
| Email addresses are not verified | Accounts are isolated and nothing trusts an email address yet (RISK-20); the owner can close sign-up | Before sharing, invites or email features |
| No committed real-browser check for the app itself (the site has `pnpm site:audit`) | Wave 0 was checked in real Chrome against production with throwaway accounts that were then deleted (devlog #012); a committed check should use local workerd and D1 instead | Early in Wave 1, before the next UI slice merges |

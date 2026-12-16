# Known Gaps

Things deliberately deferred or accepted. Each links to the risk or decision that explains it. A gap leaves this list when the work that closes it ships, and the devlog entry says so.

| Gap | Why it is accepted for now | Revisit |
| :--- | :--- | :--- |
| The Worker can decrypt every stored key | Self-hosted personal assistant; see [ADR-0003](adr/0003-encrypted-provider-secrets.md) | If Jarvis becomes multi-tenant SaaS |
| No copy of the production `VAULT_KEY` exists outside Cloudflare | Generated and set without ever being printed, so it cannot leak from a laptop. If it is lost, users re-enter their keys ([RISK-03](BUGS_AND_MITIGATIONS.md#risk-03)) | Before more than a handful of users |
| DNS rebinding is only partly covered by the SSRF guard | Workers egress cannot reach private networks; see [ADR-0005](adr/0005-ollama-reachability-and-ssrf.md) and [RISK-04](BUGS_AND_MITIGATIONS.md#risk-04) | If a non-Cloudflare runtime is added |
| Browser-direct models work only on the computer (or network) running them | The browser calls them directly, so a phone cannot reach a laptop's `localhost`; a tunnel and the server transport cover other devices ([RISK-05](BUGS_AND_MITIGATIONS.md#risk-05), [Ollama guide](OLLAMA.md)) | If a relay is ever worth its complexity |
| A browser-direct reply over 60 KB is saved only while the page stays open | Browsers cap `keepalive` requests at 64 KB, so a very long reply stopped by closing the tab can be lost | If long replies turn out to be common |
| Long conversations drop their oldest messages | The first context strategy keeps the newest messages that fit; the `ContextStrategy` port lets summarisation replace it | After S24 (memory) |
| Conversation search is a simple text match over at most 200 results | Enough for one person's history; FTS5 can replace it behind the same route | If history grows past a few thousand messages |
| No rate limits yet | One owner, sign-up can be closed ([RISK-13](BUGS_AND_MITIGATIONS.md#risk-13)) | S27 |
| Browser speech recognition sends audio to the browser maker | Chrome and Edge recognise speech on their own servers, not on the device. Voice settings say so, and the server engines (Workers AI, or OpenAI and Groq with the user's own key) are the alternative ([ADR-0004](adr/0004-hybrid-speech-engines.md)) | — |
| Whisper can "hear" a word in silence | Whisper models sometimes return a short phrase such as "You" for a recording with no speech, so holding the button without speaking can send it | S18 (voice activity detection) |
| Workers AI speech (speech-to-text and, since S16, spoken replies) is billed to the Cloudflare account that runs Jarvis, local development included | It needs no key, which is the point; usage is small for one person and shows in the Cloudflare dashboard. When the browser can't speak, Workers AI is the fallback, so those replies are billed too | S27 (usage tracking) |
| Workers AI voices have no speed control | Deepgram Aura on Workers AI takes no speed setting, so Voice settings hide the slider for it; OpenAI (0.5–2×) and ElevenLabs (0.7–1.2×) have one | If Workers AI adds it |
| Safari may block a reply spoken by a server voice without a fresh click | Safari's autoplay rules are stricter than Chrome's; the error says so and Read aloud (a click) plays it. Browser voices are unaffected | S17 (one unlocked audio context for playback) |
| Voice is checked with Chrome's fake microphone, a scripted recogniser and a recording `speechSynthesis` | Headless Chrome has no speech service or audible output, so the audit drives real capture with a synthetic device and scripts recognition and speech. A real microphone, real recognition and real speakers are tried by hand | When a hosted speech test service is worth it |
| A reply is read aloud only once it has finished | S15 and S16 speak the whole reply after streaming ends, so long replies wait before the first word. Server voices fetch the next piece while one plays, so there are no gaps once speech starts | S17 (streaming speech pipeline) |
| Memory recall is keyword-based in v0.1.0 | Keeps D1-only; Vectorize is a backlog item | After S24 usage data |
| No realtime speech-to-speech model | Chunked pipeline meets the latency target; see [ADR-0004](adr/0004-hybrid-speech-engines.md) | Post v0.1.0 backlog |
| Email addresses are not verified | Accounts are isolated and nothing trusts an email address yet ([RISK-20](BUGS_AND_MITIGATIONS.md#risk-20)); the owner can close sign-up | Before sharing, invites or email features |
| The site's plan and quality numbers are snapshots | The build stays offline and deterministic; `pnpm site:snapshot` refreshes them at each wave close-out | — |

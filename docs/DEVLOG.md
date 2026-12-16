# Living Devlog

A chronological engineering journal recording decisions, progress, surprises and lessons learned. Add a concise entry at the end of each slice and at every wave close-out.

---

## Entry Template

```markdown
## Entry #NNN — SXX: Title (#issue)
**Date:** YYYY-MM-DD | **Slice(s):** `SXX` | **Wave:** Wave X | **Status:** In Progress / Completed

### What Was Built
- Concrete bullet points of shipped code or config.

### Key Decisions & Trade-offs
- Why we chose approach A over approach B (link an ADR if one was written).

### Gotchas / Friction
- Anything unexpected (link to `BUGS_AND_MITIGATIONS.md` entries).

### Metrics (voice slices)
- Time-to-first-token, time-to-first-audio, browser(s) tested.

### Next Up
- Immediate next slice or task.
```

---

## Entry #001 — Project Kickoff & Delivery Plan
**Date:** 2026-12-15 | **Slice(s):** Pre-S01 (planning) | **Wave:** Stage 0 | **Status:** Completed

### What Was Built
- Product roadmap: **6 waves, 11 epics, 29 vertical slices (`S01`–`S29`)**, each with a user story, feature, acceptance criteria and a definition of done (`docs/PRODUCT_ROADMAP.md`, generated from `scripts/github/roadmap_data.py`).
- Architecture blueprint: one Cloudflare Worker (Hono API + Vite React SPA) on D1, organised as a modular monolith with ports and adapters (`docs/ARCHITECTURE.md`).
- Methodology with the 10-step slice loop, wave close-out, DoR/DoD and SOLID review checklist (`docs/METHODOLOGY.md`).
- ADRs 0001–0005: stack, provider ports/adapters, encrypted secrets vault, hybrid speech engines, Ollama reachability and SSRF.
- GitHub process tooling carried over from the Superboard project: `bootstrap-github.py`, `setup-project.py`, `ticket.py`, issue and PR templates.

### Key Decisions & Trade-offs
- **One OpenAI-compatible adapter for five providers.** OpenAI, OpenRouter, Groq, xAI and Ollama (`/v1`) share one streaming code path configured by presets; Anthropic gets its own adapter. Fewer code paths, one contract suite.
- **Speech engines are hybrid.** Browser Web Speech is the zero-cost default; server engines (OpenAI, Groq Whisper, ElevenLabs, Workers AI) proxy through the Worker so keys never reach the browser.
- **Ollama needs a browser-direct transport.** A Worker cannot reach `localhost`, so local endpoints are called from the browser; the server path requires a public tunnel URL and passes an SSRF guard.
- **Text first, then voice.** Wave 1 ships a complete text assistant so every voice slice builds on a proven chat contract.

### Next Up
- Bootstrap GitHub labels, milestones, epics, slices and the `Jarvis delivery` board.
- Pull **S01 — Walking Skeleton & D1 Health Check**.

---

## Entry #002 — Public Repository & Branch Protection
**Date:** 2026-12-15 | **Slice(s):** Pre-S01 (chore) | **Wave:** Stage 0 | **Status:** Completed

### What Was Built
- Made `decagondev/jarvis-app` public after scanning the tracked files and full history for secrets (none found; `.dev.vars.example` holds empty values only).
- Protected `main`: PR required, linear history, conversation resolution, no force pushes or deletion. Squash-only merges with auto-deleted branches.

### Key Decisions & Trade-offs
- **Public over private:** branch protection on a free private repo is not available, and public Actions minutes are free. Nothing in the plan is sensitive; secrets live only in Worker secrets and `.dev.vars` (git-ignored).
- **Required status check deferred to S02:** a required check that no workflow reports would block every merge, so S02 adds the CI job and then makes `eval-gate` required.

### Next Up
- Pull **S01 — Walking Skeleton & D1 Health Check (#12)**.

---

## Entry #003 — Plan the Devlog Site (Epic E12)
**Date:** 2026-12-15 | **Slice(s):** Pre-S01 (planning) | **Wave:** Stage 0 | **Status:** Completed

### What Was Built
- Added **Epic E12 — Devlog Site & Project Story** with six slices (`S30`–`S35`), modelled on the Superboard project site: a dependency-light static generator that turns this repo's own markdown and data into a site, published as a Cloudflare static-assets Worker once the owner approves.
- The plan generator now supports slices scheduled outside their epic's home wave and a docs-appropriate definition of done for site slices.

### Key Decisions & Trade-offs
- **Ship the site early.** Superboard built its site in Wave 4 and had to backfill; here the foundation, devlog pipeline and publishing land in Wave 0 (`S30`–`S32`), so every entry from #001 onwards appears as it is written. Status/engineering pages follow in Wave 1 (`S33`–`S34`); gallery, voice demos and latency pages wait for screenshots and usage data in Wave 5 (`S35`).
- **New ids, not renumbering.** Slices keep their ids because the bootstrap matches issues by title; site slices take `S30`+ and are scheduled by milestone.
- **Shared design tokens.** The site reuses the app's S05 tokens file so the two stay visually identical.
- **Devlog format is part of the contract.** Entries carry a `**Date:**` field, which the site parser must accept; a malformed entry fails the build.

### Next Up
- Pull **S01 — Walking Skeleton & D1 Health Check (#12)**.

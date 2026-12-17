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

---

## Entry #004 — S01: Walking Skeleton & D1 Health Check (#12)
**Date:** 2026-12-15 | **Slice(s):** `S01` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- One Cloudflare Worker serving the Vite React SPA as static assets and Hono under `/api/*` (`wrangler.jsonc`: D1 binding `DB` → `jarvis-db`, SPA fallback, `run_worker_first` for `/api/*`).
- Per-request Drizzle middleware (`src/worker/middleware/db.ts`); `GET /api/health` runs `SELECT 1` and returns `{ status: "ok", db: "connected", timestamp }` or **503** `{ status: "error", db: "disconnected" }`. The raw D1 error is logged, never returned. Unknown `/api` paths get a JSON 404 instead of the SPA.
- Typed Hono RPC client (`createApiClient` / `api`) imported by type only, and a React page that shows connected, database-down and API-down states through TanStack Query.
- `node:sqlite` D1 test harness (`src/worker/test-utils/d1-sqlite.ts`, adapted from Superboard) with foreign keys, batch rollback, positional `raw()` and a failing-D1 for fault injection.
- 14 tests across harness, route, client and component layers.

### Key Decisions & Trade-offs
- **503, not 500, when D1 is down**, so monitors read it as "service unavailable" rather than a code bug; the error detail stays in the logs.
- **Pinned the Cloudflare Vite plugin to 1.x** (BUG-001): 2.0 replaces `wrangler.jsonc` with `cloudflare.config.ts` (`cf/config`). Staying on `wrangler.jsonc` keeps one config for dev, D1 migrations and deploy, matching Superboard.
- **Separate `vitest.config.ts`** so tests never start workerd; worker tests run in Node against real SQLite, client tests opt into jsdom per file.
- **Typecheck per project** (BUG-003) instead of composite references.

### Gotchas / Friction
- Fresh installs resolved TypeScript 7, Vite 8, Vitest 5 and Hono 5, all newer than Superboard; logged as RISK-18.
- pnpm runs via `corepack pnpm` here (BUG-002); jsdom wants Node ≥ 24.15 (RISK-19).

### Verification
- `pnpm typecheck`, `pnpm test` (14 passed) and `pnpm build` green. The gate script and CI arrive in S02.
- Real runtime: `vite dev` on workerd with a local D1 returned 200 `connected` from `/api/health`, a JSON 404 for an unknown API path, and the SPA for client routes.
- Checked that a misspelled route in the client fails typecheck (RISK-15), that the client bundle contains no Worker code, and mutation-checked that leaking the D1 error fails a test.

### Next Up
- **S02 — Schema Pipeline, CI & Eval Gate (#13).**

---

## Entry #005 — S02: Schema Pipeline, CI & Eval Gate (#13)
**Date:** 2026-12-15 | **Slice(s):** `S02` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- Drizzle migration pipeline: `drizzle.config.ts`, first migration `0000_init_app_settings.sql` (an `app_settings` key/value table for operator settings such as the sign-up switch), and `db:generate`, `db:migrate:local`, `db:migrate:remote` scripts. Wrangler applies the same folder.
- `pnpm eval:gate` (`scripts/eval/gate.mjs`): Biome lint/format → typecheck → Vitest (the JSON report must show no failed, skipped or todo tests) → production build.
- GitHub Actions CI (`.github/workflows/ci.yml`) runs the gate on every PR and on main as the `eval-gate` job, which is then made a required check on `main`.
- Source layout from ARCHITECTURE.md: `src/shared/{ports,validators,utils}`, `src/worker/adapters`, `src/client/features` (the health status moved to `features/health`).
- Architecture test enforcing layer boundaries, and a schema-drift test that applies every migration and compares tables, columns and NOT NULLs with the Drizzle schema.

### Key Decisions & Trade-offs
- **Biome instead of ESLint** (BUG-005): typescript-eslint cannot run on TypeScript 7. Biome needs no TypeScript, and lints and formats in about 0.4 s.
- **Boundaries as tests, not lint config.** Biome cannot allow type-only imports, so a small import parser in `src/architecture.test.ts` enforces "client imports only types from the Worker", "shared imports neither side" and "Worker never imports client". The same test will enforce "services never import adapters" once those exist.
- **A drift test instead of trusting `drizzle-kit`.** Forgetting `db:generate` after a schema change now fails the suite.
- **LF everywhere** via `.gitattributes` (BUG-006).

### Verification
- Gate green locally: 27 tests.
- Mutation checks: a value import of Worker code from the client fails the architecture test; a schema column without a migration fails the drift test.
- `pnpm db:migrate:local` applied the migration to the local D1 through Wrangler.

### Next Up
- **S03 — One-Command Cloudflare Deploy & Smoke Test (#14).**

---

## Entry #006 — S03: One-Command Cloudflare Deploy & Smoke Test (#14)
**Date:** 2026-12-15 | **Slice(s):** `S03` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- `pnpm run deploy` (`scripts/deploy/deploy.mjs`): resolves or creates the remote `jarvis-db` and writes its id into `wrangler.jsonc`, builds, applies remote migrations, runs `wrangler deploy`, then smoke-tests the deployed URL.
- `pnpm smoke [-- --url …]` (`scripts/smoke/health.mjs`): checks `/api/health` is `ok` + `connected` and is JSON (not the SPA), retrying network errors only.
- `docs/DEPLOYMENT.md` with secrets (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `VAULT_KEY`, `SIGNUP_OPEN`), smoke test and rollback.
- **First live deploy: https://jarvis.tomtarpeydev.workers.dev** (D1 `jarvis-db`, `0d52055e-812e-43b0-8385-b78fc4652a89`).
- `eval-gate` is now a required status check on `main` (S02 follow-up).

### Key Decisions & Trade-offs
- **Migrate before deploy.** A failed migration stops the deploy, so new code never runs on an old schema. Migrations are forward-only, so this order is the safe one.
- **The deploy fails unless the smoke test passes**, so "deployed" always means "deployed and answering with a working database".
- **Wrangler runs through Node directly**, not through corepack/pnpm shims, which can fail silently on Windows (a Superboard lesson). npm steps run as one command string to avoid Node's DEP0190 warning.

### Verification
- Gate green: 37 tests, including deploy helpers (finding the DB, rewriting only `database_id` while keeping comments, URL parsing) and the smoke check (ok, 503, SPA instead of JSON, retries, argument parsing).
- Live: `pnpm smoke -- --url https://jarvis.tomtarpeydev.workers.dev` passes; `/` serves the SPA; unknown `/api` paths return the JSON 404.

### Next Up
- **S04 — Accounts & Protected Routes (Better Auth) (#15).**

---

## Entry #007 — S04: Accounts & Protected Routes (Better Auth) (#15)
**Date:** 2026-12-15 | **Slice(s):** `S04` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- Better Auth (email + password) on D1, built per request (`src/worker/lib/auth.ts`). Session cookie is HttpOnly, SameSite=Lax and Secure on https (asserted by a test). Passwords are 10–128 characters.
- **Default-deny API guard** (`src/worker/middleware/auth.ts`): `sessionMiddleware` resolves the user, `requireUser` returns 401 for every `/api` path not on a short public allow-list (`/api/health`, `/api/config`, `/api/auth/*`). A route-table test walks every registered route.
- Sign-up gate: `SIGNUP_OPEN=false` makes sign-up return 403 `SIGNUP_CLOSED` before anything is written; existing users can still sign in. `GET /api/config` tells the UI.
- `GET /api/me`, and `GET`/`PUT /api/settings` backed by a new `user_settings` table (theme), validated with shared Zod schemas and scoped by the session user.
- Migration `0001_auth_and_user_settings.sql` (`user`, `session`, `account`, `verification`, `user_settings`).
- Client: `AuthService` interface with a Better Auth implementation injected through React context; sign-in/create-account screen with inline validation (`aria-invalid` + `aria-describedby`), friendly server errors in an alert, closed sign-up handling; signed-in header with sign-out.

### Key Decisions & Trade-offs
- **Allow-list, not per-route guards.** Superboard attached `requireAuth` route by route. Here everything under `/api` is protected unless listed public, so forgetting a guard is impossible and the route-table test proves it. Side effect: signed-out callers get 401 (not 404) for unknown API paths.
- **UI depends on an `AuthService` interface** (dependency inversion), so screens are tested with an in-memory fake and Better Auth stays swappable.
- **Session from `/api/me`** rather than Better Auth's React hooks: one source of truth that also exercises the guard.
- Email verification is not enforced yet (RISK-20, KNOWN_GAPS).

### Verification
- Gate green: 58 tests (API: sign-up/in/out, cookie flags, sign-up gate, config, route table, unknown paths, settings defaults/ownership/validation; client: validation, flows, server errors, closed sign-up, sign-out).
- Mutation checks: removing the guard fails 3 tests; dropping the settings `user_id` filter fails the ownership test; disabling the sign-up gate fails its test.
- Real runtime (workerd + local D1): anonymous `/api/me` 401 → sign-up 200 → `/api/me` returns the user → settings saved and read back → sign-out → old cookie 401; health stays public.
- Browser look: covered by component tests and the runtime flow; an in-browser visual pass is still to do (the S05 shell replaces this placeholder UI).

### Next Up
- **S05 — App Shell, Design Tokens & Settings Layout (#16).**

## Entry #008 — S05: App Shell, Design Tokens & Settings Layout (#16)
**Date:** 2026-12-16 | **Slice(s):** `S05` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- **Design tokens** (`src/client/styles/tokens.css`): `--jv-*` variables for light and dark themes, an OS-dark fallback when no theme is chosen, and reduced motion. Tailwind v4 is wired in through `@theme inline`, so utilities such as `bg-surface`, `text-muted` and `border-line` read the tokens. The devlog site (S30) will import the same file.
- **Contrast test** (`tokens.test.ts`): computes WCAG contrast for 13 text/background pairs in each theme (AA, 4.5:1) and the focus ring against the canvas (3:1). It also checks that the OS-dark block matches the explicit dark block exactly.
- **App shell** (`features/shell`): skip link, header with a conversations drawer toggle (`aria-expanded`) for small screens, Settings link and sign-out, a conversations sidebar with an empty state, and the main area wrapped in an error boundary. The assistant stage greets the user and shows API health.
- **Tiny router** (`lib/router.tsx`): `navigate`, `usePathname` (`useSyncExternalStore`), `matchPath` and `Link`. There are only a handful of routes, so no router dependency.
- **UI primitives** (`components/`): toast (a polite live region; errors stay until dismissed), dialog (native `<dialog>`), empty state and error boundary.
- **Settings layout**: Providers, Voice, Assistants and Account tabs as a WAI-ARIA tablist. Arrow keys, Home and End move between tabs, and the URL follows the tab (`/settings/:tab`). The Account tab saves the theme to `/api/settings` and applies it at once. An inline script in `index.html` applies the remembered theme before first paint, so there's no light flash.
- Sign-in screen restyled on the tokens.

### Key Decisions & Trade-offs
- **Tokens as CSS variables, Tailwind on top.** The tokens are the single source and Tailwind is only the delivery mechanism, so the static devlog site can use them without Tailwind.
- **Theme lives on the account and in `localStorage`.** The account is the source of truth across devices. `localStorage` only prevents a flash on load.
- **Contrast is checked from the tokens, not by axe.** jsdom has no layout, so axe runs with `color-contrast` off and the token test covers contrast instead.

### Gotchas / Friction
- Keying the error boundary by the full path remounted the settings page on every tab change, which threw away keyboard focus. The keyboard test caught it. The boundary is now keyed by the top-level section.
- Biome needed `css.parser.tailwindDirectives` to parse `@theme`. It also rejects `tabIndex` on a tab panel; the panels always have content, so the attribute was dropped.

### Verification
- Gate green: 100 tests in 42 suites, covering contrast, router, toast, dialog, empty state, error boundary, shell landmarks, axe on the stage and on settings, the drawer, tab keyboard navigation with focus and URL, theme save and apply, and a theme saved on another device.
- Mutation check: removing the focus call in tab navigation fails the keyboard test.
- Build output checked: Tailwind utilities resolve to the tokens, and the dark-theme block and pre-paint theme script ship.
- An in-browser visual pass is still to do; it will happen with the live deploy at the wave close-out.

### Next Up
- **S30 — Devlog Site Foundation (#44).**

## Entry #009 — S30: Devlog Site Foundation & Design System (#44)
**Date:** 2026-12-16 | **Slice(s):** `S30` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- **Static site generator** (`scripts/site/`), modelled on the Superboard project's site. `pnpm site:build` turns the repository's own docs into plain HTML, CSS and JavaScript in `site-dist/`. Its only dependency is `marked` (ADR-0006).
- **Pages:** home (the plan at a glance and the six waves), roadmap, architecture, process, deployment, known gaps, a decisions index with one page per ADR (found on disk), and a 404. Links between docs become site links, and links to docs without a page render as plain text.
- **One design system.** The build prepends the app's `src/client/styles/tokens.css` to the site stylesheet, and `site.css` may use only `--jv-*` tokens. A test rejects literal colours and undefined tokens, so the S05 contrast test covers every colour on the site.
- **Layout:** skip link, header navigation that marks the current section, search dialog (`/` or Ctrl+K) over a build-time index, a theme toggle that follows the OS until the reader chooses, and a footer with the snapshot date (the last commit's date) and version.
- `pnpm site:dev` serves on localhost and rebuilds when the docs, site files or tokens change. **`pnpm site:audit`** checks the build in real Chrome: axe in both themes at 1280 px and 360 px (with real colour contrast), no horizontal overflow, the theme toggle, search and the 404 page.
- The eval gate now builds the site, so CI builds it on every PR. `docs/SITE.md` explains how it all works.

### Key Decisions & Trade-offs
- **Generator, not a framework** (ADR-0006): the site is a few dozen pages of rendered markdown, so a framework's dependency tree and upgrade cadence would cost more than the code it saves.
- **The site follows the OS theme by default**, like the app; Superboard's site forced dark.
- **The real-browser audit moved forward from S32** because the S30 definition of done asks for a real-browser review at phone width. Headless Chrome screenshots can't go below about 500 px, so a viewport-emulating audit was the only honest way to check 360 px. S32 adds the CSP to it.

### Gotchas / Friction
- **BUG-008:** the dev server's traversal guard compared a resolved path against an unresolved output folder, so a forward-slash folder path on Windows served 404 for every page. Found while serving the site for screenshots.
- **BUG-009:** on ADR pages both Architecture and Decisions were marked current, because `/engineering/` is a prefix of `/engineering/decisions/`. Found in the screenshots.

### Verification
- Gate green: 126 tests (26 for the site): output and determinism, every internal link and anchor resolves, no links to `.md` files, landmarks and a single `h1` per page, axe on every page, theme boot before paint, token-only CSS, theme toggle, markdown rendering, search ranking, and path traversal.
- Mutation checks: removing the traversal guard, the separator fix and the longest-match navigation each fail a test.
- `pnpm site:audit` passed in real Chrome: 14 pages × 2 themes × 2 widths with no axe violations or overflow, plus the behaviour checks. Screenshots reviewed at both widths in both themes.

### Next Up
- **S31: Devlog & Bugs Pipeline (#45).**

## Entry #010 — S31: Devlog & Bugs Pipeline from the Living Docs (#45)
**Date:** 2026-12-16 | **Slice(s):** `S31` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- **Devlog pages** (`scripts/site/devlog.mjs`): every `## Entry #NNN` becomes a page with an entry rail (number, date, Latest badge), slice pills linking to their GitHub issue, a wave pill linking to that wave in the roadmap, a status pill, the entry's sections, and previous/next links.
- **A strict parser.** It reads the Jarvis meta line (`**Date:** | **Slice(s):** | **Wave:** | **Status:**`). The build fails, naming the entry and line, on a missing or malformed meta line, a bad date, an empty status, a missing "What Was Built" section or a gap in the numbering.
- **Devlog index** with a sticky "Where it is now" card: current stage (from the roadmap's stage table), latest slice, slices done, waves done and the last entry date. Progress comes from the devlog itself: a slice is done when a Completed entry names it.
- **Bugs & Mitigations page**: bug and risk tables with row anchors (`/bugs/#bug-007`), stats, and severity, status and area filters. The filter forms are hidden in the HTML and shown by script, so without JavaScript the tables are complete. A deep link to a filtered-out row reveals it. Every bug and risk is in the search index.
- **Atom feed** at `/devlog/feed.xml`, linked from the devlog pages. The site's own address is now in `site/data/links.json`.
- The home page now shows real progress (slices shipped, waves complete, bugs fixed), the latest entry and a progress bar per wave. Links from any doc to `DEVLOG.md#entry-…` or `BUGS_AND_MITIGATIONS.md#bug-…` now land on the right page and row.

### Key Decisions & Trade-offs
- **Progress is derived, not recorded.** Superboard snapshotted the board into a JSON file. Here the devlog is the record, so the site can't disagree with it, and no snapshot step can go stale.
- **Fail the build rather than skip a bad entry.** A silently missing entry is worse than a red CI run that names the line to fix.
- **Area filters use the top-level area** ("Tooling / Vite" → Tooling), so the chips stay few as the register grows.

### Verification
- Gate green: 151 tests (51 for the site), covering the parser on good input, eight malformed cases, the real devlog, register parsing against the real file, status buckets, stage and wave progress (including a wave completing), link mapping, a well-formed Atom feed, the built pages, and the filters with a deep link.
- Mutation checks: disabling the meta-line check fails the malformed-entry tests, and making every row visible fails the filter test.
- `pnpm site:audit` passed in real Chrome: 26 pages in both themes at 1280 px and 360 px, plus the filters, a deep link, devlog navigation and the feed. Screenshots reviewed.

### Next Up
- **S32: Owner-Gated Publish (#46).**

## Entry #011 — S32: Publish the Devlog Site (Owner-Gated) (#46)
**Date:** 2026-12-16 | **Slice(s):** `S32` | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- **`jarvis-site`**, a static-assets-only Worker (`wrangler.site.jsonc`) that serves `site-dist/` and uses `404.html` for unknown paths.
- **Security headers.** The build writes `_headers` with a strict Content-Security-Policy: same-origin only, no inline styles, one inline script (the theme boot) allowed by hash, and no framing, plugins or form posts. It also sets nosniff, frame denial, referrer and permissions policies, and cache rules. The dev server and the audit apply the same file.
- **Owner-gated publishing.** `pnpm site:deploy` exits before building unless given `--owner-approved`. `.github/workflows/site.yml` runs only after CI succeeds on a push to `main`, and only when the repository variable `SITE_DEPLOY_ENABLED` is `true`.
- `pnpm site:audit` now checks the served headers too. Any CSP violation shows up as a console error, which fails the audit.
- The site address is in `site/data/links.json` and linked from the README. A custom domain is the owner's call.

### Key Decisions & Trade-offs
- **Stricter than Superboard's policy.** Superboard allowed inline style attributes for table alignment. Here alignment is a CSS class, so `style-src 'self'` stands with no `unsafe-inline` at all.
- **Deploy after CI, not alongside it.** The site workflow triggers on the CI workflow's success, so a red `main` never publishes.
- **Not published yet.** The site is ready, but going public is the owner's decision. Until then, the variable and secrets stay unset.

### Gotchas / Friction
- Writing this entry completed Wave 0's last slice, and a devlog test that had today's stage hard-coded failed. The card was right; the test now computes its expected values from the same sources.

### Verification
- Gate green, with 62 site tests. The publish tests cover `_headers` parsing and matching, the CSP directives and hash, every built page being free of extra inline scripts, inline styles, inline handlers and third-party scripts, the deploy script exiting with code 2 and building nothing without approval, the Worker config, the workflow guards, and the README link.
- Mutation check: putting back inline `style` alignment fails the policy test.
- `pnpm site:audit` passed in real Chrome under the production headers: 27 pages in both themes at both widths, with no CSP violations.

### Next Up
- **Wave 0 close-out:** set the production auth secret, deploy the app, run the live smoke test, walk the Stage 1 exit gate, and ask the owner about publishing the site.

## Entry #012 — Wave 0 Close-Out: Live, Verified and Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 0 close-out (S01–S05, S30–S32) | **Wave:** Wave 0 | **Status:** Completed

### What Was Built
- **Production is complete for Wave 0.** A random `BETTER_AUTH_SECRET` was set as a Worker secret (generated and piped straight into Wrangler, never printed or stored), migration `0001` was applied to the remote D1, and `main` was deployed to <https://jarvis.tomtarpeydev.workers.dev>.
- **The live app was checked from outside.** `pnpm smoke` passes. Health and config are public, while `/api/me`, `/api/settings` and unknown API paths return 401 when signed out. The SPA serves its deep links. A throwaway account then signed up (the session cookie is HttpOnly, Secure and `__Secure-` prefixed), read `/api/me`, saved and re-read settings, and signed out, after which the old cookie got 401.
- **The live app was checked in real Chrome.** A scratch Playwright script drove sign-up, sign-in, the shell, the mobile drawer, keyboard tab navigation in settings, and saving a theme across a reload. It ran axe at 1280 px in light and 390 px in dark. That run found three bugs jsdom couldn't, all fixed, deployed and re-checked: BUG-010 (a link told apart by colour alone), BUG-011 (theme radio lag, no rollback on a failed save) and BUG-012 (a drawer that couldn't be closed from the keyboard). It also prompted a phone header polish. One run timed out once on choosing "Match my device" just after a reload. The next full run passed every check, so it's recorded here as an unexplained intermittent failure, not a fix.
- Every throwaway account was deleted from the production D1 afterwards, rows inspected first. Production has no users until the owner signs up.

### Stage 1 exit gate (Walking Skeleton)
- [x] A signed-in user sees the shell on the live `*.workers.dev` URL (real Chrome, both themes, desktop and phone)
- [x] `pnpm eval:gate` and CI green on every merge
- [x] `pnpm smoke` passes against production
- [x] The devlog site builds in CI and renders every devlog entry and the bugs register
- [ ] The site is published once the owner approves. It's ready (`pnpm site:deploy -- --owner-approved` or `SITE_DEPLOY_ENABLED`) and waiting on that decision

### Retrospective
- **What went well:** vertical slices kept every merge deployable. The eval gate caught regressions early. Mutation checks proved the important tests could fail, and the test-first fixes made each bug reproducible before it was fixed.
- **What hurt:** jsdom can't see layout, computed styles or real focus behaviour. All three post-deploy bugs lived there. Toolchain majors (TypeScript 7, Cloudflare Vite plugin 2) cost time at the start (BUG-001, BUG-005).
- **Change for Wave 1:** run a real-browser check of the app before merging UI slices, not only at the wave close-out. The site already has `pnpm site:audit`; the app needs the same against local workerd and D1, so no production accounts are involved. That's a known gap until it's built.
- **Process:** the loop now runs a whole wave without stopping between slices, as the owner asked, and only pauses for owner-only decisions.

### Decisions waiting on the owner
- Publish the project site (and whether to use a custom domain).
- Whether to make the `Jarvis delivery` board public, so the site could link to it.
- Whether to close sign-up (`SIGNUP_OPEN=false`) once the owner has an account (RISK-20).

### Next Up
- **Wave 1 — The Brain**, starting with **S06: Encrypted Provider Connections (#17)**.

## Entry #013 — S06: Encrypted Secrets Vault & First Provider Connection (OpenAI) (#17)
**Date:** 2026-12-16 | **Slice(s):** `S06` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **`SecretVault` port and an AES-256-GCM adapter** on WebCrypto. It takes its key from the `VAULT_KEY` Worker secret, uses a fresh 12-byte IV for every seal and stores the key version for rotation. Each seal binds the owner and row (`provider_connections:<user>:<id>`) as additional authenticated data.
- **The `provider_connections` table** (migration `0002`). The key is stored only as ciphertext, IV and version, plus a masked hint (`sk-…abcd`).
- **A per-request `Container`** built by middleware. It holds a lazily built vault, the provider registry and the platform `fetch`, so routes that never touch secrets work without a vault key, and tests inject fakes.
- **A provider registry over shared preset data** (`src/shared/providers/presets.ts`). For now it has OpenAI only; S07 adds the rest. The settings form renders from the same data.
- **`/api/connections`:** list, create, rename, replace the key, delete, and `POST /:id/test`. A test lists models with the opened key and reports one of ok (with latency), auth error, upstream error or network error. Responses never carry the key.
- **Providers settings tab:** an empty state, add and edit dialogs (the key field is write-only, and an existing key shows as its hint), test results announced in a status region, and delete after confirming.
- **`pnpm app:audit`,** a committed real-Chrome check of the app. It applies local D1 migrations, starts the dev server (local workerd and D1), signs up a throwaway account, and at 1280 px light and 360 px dark runs axe, checks overflow, the drawer, the tabs, the provider flow, the theme save and sign-out. `--url` points it at a deployment. This closes the Wave 0 retrospective action and its known-gaps row.

### Key Decisions & Trade-offs
- **Context binding beyond the ADR.** Binding owner and row as additional data costs nothing and turns a database-level swap of ciphertexts into a refusal (`409 key_unreadable`) instead of using someone else's key. ADR-0003 is updated.
- **No base URL yet.** The OpenAI connection always uses the preset URL. User-editable base URLs arrive in S07 together with the SSRF guard, so no unguarded server-side URL ever existed.
- **Test by listing models.** It is authenticated, spends no tokens, and is the same call S08 needs for model discovery. Redirects are not followed.
- **A missing vault key answers `503 vault_not_configured`**, without crashing the API: listing still works.

### Gotchas / Friction
- None of note. The default-deny route-table test picked up all five new routes with no edits, as designed.

### Verification
- Gate green. New tests:
  - the vault's round trip, fresh IV, wrong context, tampering, wrong key, rotation and bad keys;
  - the tester's ok, 401/403, 5xx, network failure and no-key cases;
  - routes: masked responses, ciphertext at rest, rename keeps the ciphertext, a new key reseals, validation, IDOR on every route, a swapped ciphertext refused without any outbound call, and the missing vault key;
  - the UI flows plus axe.
- Mutation checks: dropping the `user_id` scope fails the IDOR test, adding `keyIv` to the view fails both masking tests, and sealing with a fixed context fails the open tests.
- `pnpm app:audit` passed every check in real Chrome against local workerd and D1. That included a real call to OpenAI with a fake key, which reported "Key rejected", and a check that the key never appears in the page.
- The project site was published for the first time with the owner's approval (`pnpm site:deploy -- --owner-approved`). It is live at https://jarvis-site.tomtarpeydev.workers.dev: pages answer 200, unknown paths 404, and the strict CSP header is served. The owner chose manual publishing, so the site is re-published at each wave close-out and the deploy workflow's repository variable stays unset.

### Next Up
- **S07:** the remaining provider presets (Anthropic, OpenRouter, Groq, xAI, Ollama, custom), editable base URLs behind the SSRF guard, and a contract test per kind.

## Entry #014 — S07: Provider Preset Registry & All Connection Kinds (#18)
**Date:** 2026-12-16 | **Slice(s):** `S07` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **All seven connection kinds:** OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama and Custom (OpenAI-compatible). They are presets in shared data (label, base-URL mode, auth style, key required, headers allowed, help text, capabilities), with adapter factories attached in the Worker registry.
- **One OpenAI-compatible tester for five kinds**, plus an Anthropic tester (`x-api-key`, `anthropic-version`). The quirks live in the registry: OpenRouter tests `/key`, because its model list answers without a key, and it sends attribution headers.
- **The SSRF guard** (`src/shared/net/base-url.ts`) runs on save and again before every outbound call. A refusal comes back as `400 invalid_input` with the field and a message the form shows on that field.
- **Extra headers for custom gateways.** The header values are sealed with the vault (bound to the row) and the API shows only their names. Edit can replace the headers, remove them, or remove an optional key.
- **The form adapts to the preset:** the key is optional for Ollama and Custom, a base URL is required where the preset needs one, and Custom gets a headers box and help text. Ollama's help says plainly that the server needs a public or tunnel URL until S12.
- **A shared `ConnectionTester` contract** (`src/worker/test-utils/contracts/`) runs for every kind against an in-process fake server that answers 200 only to correctly authenticated requests. It covers ok, wrong key, 5xx, a redirect to the metadata address, unreachable, aborted, and no key where that is allowed.

### Key Decisions & Trade-offs
- **Hosted providers have fixed URLs.** Letting users point "OpenAI" at an arbitrary host would make the preset meaningless and widen the SSRF surface. Proxies and gateways belong under Custom.
- **Local-dev override, fenced in.** `ALLOW_PRIVATE_BASE_URLS=true` is useful with Ollama on the same machine, but it is ignored unless the app itself runs on localhost.
- **Header names in the clear, values sealed.** The list can show what is configured without opening the vault.

### Gotchas / Friction
- **BUG-013.** A custom `Authorization` header and the stored key were both sent, merged by `fetch`, because a plain object treats header names case-sensitively. Testers now build a `Headers` object. The registry test caught it before merge.
- Zod 4 replaces custom messages on record keys with "Invalid key in record", so header names are checked in a `superRefine`.
- The app audit treats any console error as a failure. Chrome logs the deliberate 400 from the guard test, so the audit now allows a 400 during that one step only.

### Verification
- Gate green with 276 tests, including:
  - the guard (23 rejected address forms, normalisation, the override);
  - the validators;
  - the contract × 7 kinds;
  - routes: every kind saved, unsafe URLs refused on save and update, a stored unsafe URL never called, the override's localhost fence, fixed-preset rules, sealed headers sent on test and never shown, removing a key or headers, and OpenRouter's path and headers;
  - the adaptive form and field errors.
- Mutation checks: removing the re-check before calling, the save-time guard, the loopback range or the https rule each fails tests.
- `pnpm app:audit` passed in real Chrome. Real OpenAI and Anthropic calls rejected fake keys, and the metadata-address URL was refused with the message on the field.

### Next Up
- **S08:** model discovery per kind (OpenAI-style `/models`, Anthropic `/models`, Ollama `/api/tags`, OpenRouter metadata), a 24 h cache, the model picker, and a default connection and model.

## Entry #015 — S08: Model Discovery & Default Model (#19)
**Date:** 2026-12-16 | **Slice(s):** `S08` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **The `ModelCatalog` port** (`ModelInfo`: id, label, context window, tools, vision, price per million tokens) with a typed `CatalogError` (`auth`, `upstream`, `network`).
- **Catalog adapters for every kind.** OpenAI-style `GET /models`, with OpenAI's embedding, audio and image models filtered out as a preset quirk. Anthropic `GET /models` with display names. Ollama `GET /api/tags`, found beside a `/v1` base URL. OpenRouter `/models` with context length, per-token prices converted to per-million, tool support and image input. All fetches share one helper: no redirects, a 15 s timeout, a 5 MB cap, and JSON checking.
- **A `models` cache table** (migration 0003), keyed by connection and model and dropped with its connection. `GET /api/connections/:id/models` serves the cache for 24 h; `?refresh=1` refetches. A failed refresh returns the older list with the error, so a flaky provider does not empty the picker.
- **A default connection and model** in `user_settings`. Settings saves are now partial updates. The default must be one of the caller's connections, deleting the connection clears it, and clearing the connection clears the model.
- **The model picker:** a searchable radio list (native keyboard support) with Tools, Vision, context and price badges. It shows 50 at a time and asks the user to search for more. It has a refresh button, the time of the last fetch, and a hand-typed model id for anything the list lacks. A **Default model** section on the Providers tab saves as soon as something is picked.

### Key Decisions & Trade-offs
- **Unknown capabilities stay unknown.** OpenAI-style lists say nothing about tools or vision, so the picker shows no badge rather than guessing. Anthropic and OpenRouter publish them, and those are shown.
- **Radio group, not a combobox.** With search and a 50-row cap, a radio group gives correct keyboard and screen-reader behaviour for free.
- **Inserts are chunked in a single batch.** D1 limits bound parameters per statement, so a 137-model list goes in chunks of 10 rows, all or nothing.

### Gotchas / Friction
- **BUG-014.** drizzle-kit wrote the new foreign key without its `ON DELETE SET NULL`. Fixed by hand, and a test now deletes a default connection.
- Hono RPC types do not include query strings unless the route validates them. The `refresh` query gets a zod validator, which also rejects junk values.
- Biome reads any function named `use…` as a hook, so `useManual` (a submit handler) was renamed.

### Verification
- Gate green with 313 tests, including:
  - the catalog contract for 7 kinds against recorded fixtures (parse, error kinds, malformed entries);
  - capability parity (every preset with `models` has a catalog);
  - routes: cache hit, refresh, TTL expiry, failed refresh keeps the cache, never-fetched error, OpenRouter metadata, a 137-model chunked insert, cascade on delete, IDOR;
  - settings: partial save, the IDOR default, clearing on delete;
  - the picker: search, badges, the 50 cap, manual id, failed refresh, axe.
- Mutation checks: removing the default-ownership check fails the IDOR test, and ignoring the TTL fails the expiry test.
- `pnpm app:audit` passed in real Chrome. A fake OpenAI key's model refresh is reported in the picker, and a hand-typed default is saved, at both widths.

### Next Up
- **S09:** the streaming `ChatModel` contract, the OpenAI-compatible streaming adapter, `POST /api/chat` over SSE with abort, and the chat UI.

## Entry #016 — S09: Streaming Chat Contract, OpenAI-Compatible Adapter & Chat UI (#20)
**Date:** 2026-12-16 | **Slice(s):** `S09` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **The `ChatModel` port** with normalised events (`delta`, `tool_call`, `usage`, `done`, `error`), and **a `ProviderError` taxonomy** (auth, rate limit, context length, bad request, not found, upstream, network) with friendly text. Mapping covers HTTP status and a peek at the body, without ever echoing it.
- **A shared, pure SSE decoder and encoder**, plus **an OpenAI chat-completions stream parser** (deltas, tool-call fragments accumulated, finish reasons, usage). Both live in `src/shared/streaming/` so the browser-direct path in S12 reuses them.
- **One streaming adapter for six kinds** (OpenAI, OpenRouter, Groq, xAI, Ollama `/v1`, Custom). It sends `stream_options.include_usage` except to Custom, which may reject it.
- **A `ChatModel` contract suite:** event order, request shape, four error kinds, an unreachable provider, abort mid-stream (the upstream is cancelled) and abort before the provider answers. It runs for all six kinds.
- **`POST /api/chat`.** It validates input (200 messages, 100k characters each, 400k in total, last message from the user), chooses the explicit or default connection and model, and streams `meta`, `delta`*, `usage`, then `done` (with time to first token and total time) or `error`. A client disconnect aborts the provider request.
- **The chat UI** in the assistant stage: a composer (Enter sends, Shift+Enter for a new line), the transcript, streamed Markdown, Stop, Copy, Retry, friendly errors with a link to Settings, the model and time to first token, and a polite "Jarvis replied" announcement instead of reading every token.
- **Safe Markdown:** model output is untrusted. Raw HTML is escaped, links keep only http(s) and mailto (new tab, no referrer), and images become links so nothing remote loads.
- **The shell is now fixed-height,** so the conversation scrolls and the composer stays in view.
- **`app:audit` runs a real chat.** A fake OpenAI-compatible provider (`scripts/app/fake-provider.mjs`) runs on localhost; the audit adds it as a Custom connection, picks a model from its list, chats through the real Worker, and presses Stop on a slow reply.

### Key Decisions & Trade-offs
- **Fetch plus our own SSE decoder, not EventSource.** EventSource cannot POST or be aborted cleanly.
- **Built-in persona and token cap** until assistants arrive in S22.
- **No persistence yet.** The client sends the history it holds; S11 moves conversations to D1.
- **Tighter SSRF guard.** Turning on the local-dev override for the audit showed it also let through the cloud metadata address. Link-local addresses are now always refused, override or not.

### Gotchas / Friction
- **BUG-015.** In real Chrome, a model radio did not check on click (a cache-driven control, like BUG-011). The pending choice is now held locally. jsdom could not see it, but Playwright's `check()` did.
- `TextDecoderStream` types clash between the DOM and Workers libraries, so the decoder uses `TextDecoder` with `stream: true`. `Array.prototype.findLastIndex` is not in the app's ES2022 lib.
- After the first message, the conversation view had no `h1` (axe `page-has-heading-one`, again only visible in real Chrome). It now has a visually hidden one.

### Verification
- Gate green with 410+ tests:
  - the SSE decoder and parser;
  - error mapping;
  - the chat contract × 6 kinds;
  - the route: SSE framing, default and explicit model, `no_model`, IDOR, validation, error events without the key, client disconnect;
  - XSS cases for the Markdown renderer;
  - the chat UI: send, history, Stop, error and retry, a start failure, no HTML from replies, copy, axe;
  - the BUG-015 regression tests.
- Mutation checks: removing the request-signal binding fails the disconnect test, and dropping the pending state fails the BUG-015 test.
- `pnpm app:audit` passed in real Chrome:
  - the model list was fetched from the fake provider;
  - a reply streamed with Markdown and its time to first token;
  - Stop kept the partial reply, and the provider saw its stream closed early (the abort crossed workerd).

### Next Up
- **S10:** the Anthropic Messages streaming adapter, passing the same contract.

## Entry #017 — S10: Anthropic Streaming Adapter (#21)
**Date:** 2026-12-16 | **Slice(s):** `S10` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **A pure Anthropic stream parser** (`src/shared/streaming/anthropic-sse.ts`). It handles `message_start` (input usage), text deltas, `tool_use` blocks with their streamed input JSON, `message_delta` (stop reason, output usage), `message_stop`, pings and mid-stream errors. Stop reasons map to the normalised finish reasons: `end_turn` to stop, `max_tokens` to length, `tool_use` to tool_calls.
- **`AnthropicChatModel`.** The system prompt goes in its own field, `max_tokens` is always sent (the API requires it), only user and assistant turns are sent, and consecutive same-role turns are merged because the API requires them to alternate. Headers are `x-api-key` and `anthropic-version`.
- **The same `ChatModel` contract suite** now runs for Anthropic with a recorded Messages wire format: order, request shape, the auth, rate-limit, context-length and overloaded failures, unreachable, and both aborts. Every chat preset now has a chat adapter, so the temporary "pending" list is gone.
- **No UI changes.** Anthropic models are selectable through the registry and picker already built.

### Key Decisions & Trade-offs
- **Usage is reported once, at the end.** Anthropic splits usage between `message_start` and `message_delta`, so the parser combines them into a single `usage` event before `done`, matching the contract.
- **Tool-use parsing now.** Tools arrive in S23, but parsing `tool_use` blocks costs little and keeps the parser complete.

### Verification
- Gate green with 425 tests: the contract × 7 kinds, parser tests (tool-use JSON, stop reasons, errors) and request-mapping tests.
- Mutation check: dropping the separate `system` field fails the contract's request-shape test and the mapping test.
- `pnpm app:audit` passed in real Chrome. A chat turn through the real Anthropic Messages endpoint with a fake key showed the friendly "rejected your API key" message and its settings link.

### Next Up
- **S11:** conversation persistence and history (conversations and messages in D1, a partial flag on stop, a context strategy, the sidebar list, rename, delete, search and auto-title).

---

## Entry #018 — S11: Conversation Persistence & History (#22)
**Date:** 2026-12-16 | **Slice(s):** `S11` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **Conversations and messages in D1** (migration 0004). Messages cascade with their conversation. Each assistant message records the model, provider, tokens, time to first token, latency and a `partial` flag.
- **`/api/chat` now works on conversations.** A turn is `{conversationId?, content}` or `{conversationId, regenerate: true}`; history is loaded from D1 rather than sent by the browser. The first turn creates the conversation with an automatic title from the first message, and the `meta` event returns its id. The reply is saved when it finishes. A stopped or cut-off reply is saved with `partial` set, and a failure with no text saves nothing, so Retry asks again.
- **A context strategy port** (`ContextStrategy`, `src/shared/ports/context.ts`). The first strategy keeps the most recent messages that fit the model's context window (from the models cache, 16k when unknown), reserving room for the system prompt and the reply. Summarisation can replace it later without touching the service.
- **`/api/conversations`:** list (newest first, with a search over titles and message text in which `%` and `_` match literally), get, rename and delete. Every query is scoped by the session user.
- **History in the UI.** Conversations have an address (`/c/:id`); the first reply moves the URL there without reloading the stream. The sidebar lists conversations with search, the open one marked `aria-current`, rename and delete dialogs, and a "New conversation" link. Reloading a conversation brings back its messages, with stopped replies still marked as stopped. Retry regenerates the last reply once the server has the message, and resends it when it never arrived (for example, no model was chosen).

### Key Decisions & Trade-offs
- **The server owns history.** The browser sends only the new message, so a turn cannot invent earlier assistant messages, and the context strategy runs where the model's window is known.
- **Partial replies are kept.** A stopped answer is often what the user wanted, and voice barge-in (Wave 3) will stop replies constantly, so losing them would be worse than marking them.
- **Search is a `LIKE` over titles and message text,** capped at 200 results. FTS5 can replace it if history grows large; the route stays the same.

### Gotchas / Friction
- **BUG-016**, found only in real Chrome: a stopped reply was never saved. When the browser disconnects, workerd ends the invocation unless `waitUntil` is already holding it open, and the save was registered only after the stream ended. The promise is now registered before streaming starts. Node tests could not see this; the audit did.
- The route effect in `useChat` first depended on its own state, so adopting a new conversation re-ran it and dropped the stream. It now follows only the route, and a just-created conversation is adopted without reloading.

### Verification
- Gate green with 450 tests: conversation routes (list, search with literal `%` and `_`, rename validation, delete cascade, IDOR), chat persistence (history, regenerate, partial on stop, nothing saved on failure, IDOR), the BUG-016 regression, the sidebar and the chat panel (load, missing conversation, retry rules, address change).
- Mutation checks: dropping the user filter from the ownership check fails both IDOR suites; not registering `waitUntil` up front fails the BUG-016 test.
- `pnpm app:audit` passed in real Chrome. It covered the conversation address, the sidebar's current item, a reload bringing back both turns with the stopped reply marked, a third turn, search by message text, rename, New conversation, reopening from history and deleting the open conversation, with axe clean.

### Next Up
- **S12:** Ollama through the browser (a direct transport for a local Ollama the Worker cannot reach), with `docs/OLLAMA.md` and a route to save those turns.

---

## Entry #019 — S12: Ollama Local Reachability (#23)
**Date:** 2026-12-16 | **Slice(s):** `S12` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **A transport on every connection.** Ollama and custom servers can be called **through the server** (a public or tunnelled `https://` address, checked by the SSRF guard) or **from this browser** (for example `http://localhost:11434/v1`). Browser connections store no key and no headers.
- **The server never calls a browser connection.** `resolve()` refuses browser rows before any outbound call, so test, models and chat return 400 with an explanation.
- **Shared adapters.** Stream start, JSON GET, the OpenAI-compatible chat model and the OpenAI-compatible and Ollama catalogs moved from the Worker to `src/shared/llm/`, because they only need `fetch`. The Worker and the page run the same code, so nothing is duplicated.
- **Browser turns are still saved.** `POST /api/conversations/turns` records the user's message (or drops the last reply to regenerate) and returns stored history; the page calls the model; `POST /api/conversations/:id/messages` saves the reply, partial if stopped. `useTurnStream` picks the path per turn, and both paths yield the same events, so the chat UI is unchanged.
- **Settings.** A "Where Jarvis calls it from" choice for Ollama and custom; browser connections hide the key and header fields and show how to set `OLLAMA_ORIGINS`, with a link to the guide. Cards for browser connections check **Reachable from this browser** (models found and latency) on view and on Test, or explain what to fix. The model picker lists models from the page.
- **`docs/OLLAMA.md`:** both options, `OLLAMA_ORIGINS` per OS, LM Studio and llama.cpp, mixed-content and local-network-prompt rules, Cloudflare Tunnel (with `--http-host-header`), and troubleshooting.

### Key Decisions & Trade-offs
- **Move the adapters to shared rather than write a client copy.** The architecture rule puts adapters under the Worker, but these are pure `fetch` code; duplicating them would let the two paths drift. Recorded in ADR-0005.
- **History still comes from the server** for browser turns, so both transports share one source of truth and the same context strategy.
- **A refusal in `resolve()`, not only in the routes.** Every server-side call goes through it, so a new route cannot forget the check. The test uses a public URL so the SSRF guard alone would not hide a missing check.
- **`keepalive` only for bodies under 60 KB.** Browsers cap keepalive requests at 64 KB; longer replies save while the page is open.

### Verification
- Gate green with 467 tests: transport rules on create and update, the no-server-call test (mutation-checked), turn and reply routes with IDOR (mutation-checked), the browser stream (stored history sent, no auth header, reply saved, partial on stop, a hint and no save on failure), turn routing (mutation-checked), and the form and reachability UI.
- `pnpm app:audit` passed in real Chrome. It added a browser-direct connection with no key field, saw it reachable from the page, chatted with the request going from the page to the local server and never to `/api/chat`, and reloaded to find the reply saved.

### Next Up
- **S33 and S34:** the site pages (home, plan, quality, providers) and engineering notes, then the Wave 1 close-out: remote migrations, deploy, live audit, retrospective and a site re-publish.

---

## Entry #020 — Site Fixes: Stat Cards and Real Diagrams
**Date:** 2026-12-16 | **Slice(s):** Owner feedback (fix) | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **The home page's stat cards render as cards again** (BUG-017, reported by the owner with a screenshot). Each card is a link holding block content, and links are inline by default, so the border and background broke into fragments around the number. The cards are now block-level, with a hover state.
- **Mermaid diagrams instead of ASCII art.** The architecture doc's system overview and voice pipeline, plus a new sequence diagram for the streaming chat flow, are ```` ```mermaid ```` blocks, so GitHub draws them too. `pnpm site:diagrams` renders each one in the installed Chrome to a light and a dark SVG, themed from the app's tokens, into `site/diagrams/`; the site shows the one for the current theme, with the description as alt text and caption and the source in a disclosure.

### Key Decisions & Trade-offs
- **Pre-rendered, committed SVGs, not the Mermaid runtime.** The site's CSP allows no inline or third-party script, and the runtime injects both; rendering in CI would need a browser in the build. Diagrams are keyed by a hash of their source, so an edited diagram has no SVG until it is re-rendered, and the build stops with the command to run. A test also fails on SVGs no diagram uses.
- **SVG text labels** (`htmlLabels: false`), because the SVGs are shown through `<img>`, where HTML labels in `foreignObject` are unreliable.
- **The voice diagram runs top to bottom** and shows only the main loop; Escape and errors are in the caption. The first version, with every transition, was too wide and shrank the text to unreadable.

### Verification
- The real-browser site audit has a new check: every card-style link must render as one box. It failed on the old CSS at both widths and in both themes, and passes now. Axe (including contrast) passes on the architecture page in both themes.
- Six tests cover the diagram pipeline: every diagram has both SVGs, no stale files, alt text and caption, a figure and never the raw block, and no script in any SVG.
- Checked by eye in Chrome screenshots of all three diagrams in both themes, and the stat cards.

### Next Up
- **S33:** the plan, quality and providers pages and the home page's stage cards.

---

## Entry #021 — S33: Home, Plan, Quality & Providers Pages (#47)
**Date:** 2026-12-16 | **Slice(s):** `S33` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **`pnpm site:snapshot`** writes two committed snapshots:
  - `site/data/plan.json`: the plan from `slices.json` and the roadmap, joined with each slice's issue and its status on the delivery board, read with the owner's `gh` login.
  - `site/data/quality.json`: a full Vitest run grouped into layers (shared logic, adapters and contracts, API routes, UI, architecture, site, tooling), the contract suites per port and provider, and the gate's steps.
- **Plan pages:** stages with exit gates and progress bars, then a page per wave listing each epic's slices with size, priority, a status pill and the issue link.
- **Quality page:** tests by layer and how each layer is tested, a provider × port grid of contract suites, the gate, and the real-browser audits.
- **Providers & voices page:** the roadmap's capability matrix. Each capability is marked *shipped* or *planned* by the slice that delivers it, read from the devlog.
- **Home page:** stat cards for slices shipped, current stage, tests, bugs fixed and waves complete, plus stage cards with progress bars. The current stage is highlighted.

### Key Decisions & Trade-offs
- **Snapshots, not live calls.** The build stays offline and deterministic: the same commit builds the same site. Freshness is a close-out step in METHODOLOGY. A test fails if the plan changes without a new snapshot, and another fails if the quality snapshot recorded a failure.
- **The matrix test runs on the code side** (`src/shared/providers/matrix.test.ts`). Every preset must have a roadmap row whose capabilities and transport match, so the page cannot promise what the code does not offer, or hide what it does.
- **Shipped status comes from the devlog**, which defines "done" for the whole site, rather than from the board snapshot, so the home page and the providers page agree.

### Gotchas / Friction
- The real-browser audit caught `label-content-name-mismatch` on the epic issue links: the accessible name ("Epic E3 issue on GitHub") did not contain the visible text "#3". jsdom's axe run did not flag it. Fixed by naming the link "Epic E3, issue #3 on GitHub".
- The first matrix rendering stripped inline code to plain text, which left stray spaces ("( /api/tags )"). Cells now keep the roadmap's inline HTML, and the shipped/planned pill replaces the tick.

### Verification
- Gate green. New tests cover the plan matching `slices.json` and the roadmap, the issue and board join, the wave pages, the layer and contract grouping, the committed quality snapshot, shipped marks and the matrix against every preset. Removing Groq's STT capability fails the matrix test (mutation check).
- `pnpm site:audit` passed on all 46 pages in both themes at 1280 and 360 px. I also checked the home, plan, wave, providers and quality pages by eye in screenshots.

### Next Up
- **S34:** engineering notes: the testing strategy page, known gaps, the ADR index and the check that every cited BUG and RISK id exists.


## Entry #022 — S34: Engineering Notes (#48)
**Date:** 2026-12-16 | **Slice(s):** `S34` | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **`docs/TESTING.md`**, the testing strategy. It covers the nine layers from static checks to the live smoke run. For each layer it says what the layer sees, what it cannot see, and which register bugs it caught, linked by id. It also states the rule that security-relevant tests are mutation-checked. The site serves it at `/engineering/testing/`.
- **`docs/KNOWN_GAPS.md`** rewritten for where the app is now:
  - nobody holds a copy of the production `VAULT_KEY`;
  - browser-direct connections only reach models the browser can reach;
  - saves that finish after the tab closes are capped at 60 KB;
  - the context strategy drops the oldest messages;
  - history search is a `LIKE`;
  - there are no rate limits yet;
  - the site's plan and quality pages are snapshots.

  Each gap links its ADR, RISK id or guide.
- **`docs/OLLAMA.md` is now a site page** (`/engineering/ollama/`), so links to it render as links.
- **An "Engineering notes" block** on every engineering page links its sibling pages.
- **`scripts/site/citations.test.mjs`** checks that every `BUG-NNN` and `RISK-NN` cited in the docs, the README, `src` and `scripts` exists in the register.

### Key Decisions & Trade-offs
- **Gaps are written down, not hidden.** Each one says what breaks, who it affects and what would close it, so a reader can judge the app's limits without reading code.
- **The citation check excludes test files.** Tests use made-up ids on purpose.

### Gotchas / Friction
- The real-browser audit flagged `empty-table-header` on the new Ollama page. The comparison table's first header cell was blank. It is now "Question".
- A quality snapshot that recorded a failure kept recording one ([BUG-018](BUGS_AND_MITIGATIONS.md)). The snapshot's own test run checks the snapshot being replaced, so the old failure kept failing it. `site:snapshot` now marks its run, and that check skips the "everything passed" assertion during it.

### Verification
- Gate green. Citing an id missing from the register fails the citation test (mutation check).
- `pnpm site:audit` passed on all 49 pages in both themes at 1280 and 360 px. I checked the testing page by eye in screenshots.

### Next Up
- **Wave 1 close-out:**
  - apply migrations 0002–0004 to production and deploy;
  - run the smoke test and the live audit;
  - walk the Stage 2 exit gate and write the retrospective;
  - refresh the snapshots and publish the site.

## Entry #023 — Wave 1 Close-Out: Live, Verified and Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 1 close-out (S06–S12, S33, S34) | **Wave:** Wave 1 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 1.**
  - Migrations `0002`–`0004` were applied to the remote D1: provider connections, models and the default model, conversations and messages.
  - `main` was deployed to <https://jarvis.tomtarpeydev.workers.dev>, and `pnpm smoke` passes.
- **The live app passed `pnpm app:audit --url`** in real Chrome, at 1280 px light and 360 px dark. The audit covered the providers flow, the masked key, the SSRF refusal, the default model, the conversations sidebar and the drawer, with axe on every screen.
  - The first run timed out after 15 s waiting for the real OpenAI API to reject a fake key while listing models. The second run passed every check.
  - That step now waits up to 45 s. It is recorded here as slowness at the provider, not an app bug.
- **Keys are encrypted at rest on the live D1.**
  - A throwaway account created an OpenAI connection with a marker key through the live API. The response did not contain the key.
  - The stored row held only a 76-character ciphertext, a 12-byte IV, the key version and the hint `sk-…6847`. The marker string appeared nowhere in the row.
- Every throwaway account was deleted from the production D1 afterwards. Child rows cascade, and the check for orphaned rows found none. Production has no users until the owner signs up.

### Stage 2 exit gate (Text Assistant, MVP-1)
- [x] **Same conversation streamed from OpenAI, Anthropic, Groq and Ollama (browser-direct).**
  - Each adapter passes the shared `ChatModel` contract suite, and the Worker streams through it end to end against the fake provider in `app:audit`.
  - Browser-direct uses the same shared adapters from the page.
  - Against the live providers this needs the owner's own keys. Nobody has added them to production yet, so the first real conversation is the owner's.
- [x] **Keys verified encrypted in D1:** checked on the live database, as above.
- [x] **Conversations persist:** server-owned history in D1, with partial replies saved on stop (BUG-016) and a searchable sidebar. Covered by route tests and the audit.
- [x] **The site shows the plan, quality, providers and engineering notes.** It is republished at this close-out.

### Retrospective
- **What went well:**
  - Moving the adapters to `src/shared/llm` let browser-direct Ollama reuse the exact code the Worker runs, with the same contract suite.
  - Running the real-browser app audit before every UI merge (the Wave 0 action) caught focus, labelling and timing problems before production.
  - The citation test and the snapshot tests keep the site honest without manual checks.
- **What hurt:**
  - Streaming in workerd has lifecycle traps. A stopped reply was dropped until `waitUntil` was registered before streaming (BUG-016).
  - Layout bugs still slip past jsdom (BUG-017), so the site audit now checks box fragmentation too.
  - A self-referencing snapshot check could lock the gate (BUG-018).
- **Change for Wave 2:**
  - Voice is browser-heavy: microphone permissions, autoplay and audio timing. Every voice slice gets a real-Chrome check with fake media devices from the start, rather than relying on jsdom.
  - Engines get the same shared contract suites as the chat adapters.

### Decisions waiting on the owner
- Close sign-up (`SIGNUP_OPEN=false`) once the owner has created an account (RISK-20).
- Whether to make the `Jarvis delivery` board public.
- Nobody holds a copy of the production `VAULT_KEY`. Losing it makes saved keys unreadable, and users would have to re-enter them (see Known Gaps).

### Next Up
- **Wave 2 — Voice I/O**, starting with **S13: Mic Capture, Push-to-Talk & Browser STT (#24)**.

## Entry #024 — S13: Mic Capture, Push-to-Talk & Browser STT (#24)
**Date:** 2026-12-16 | **Slice(s):** `S13` | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **Client voice ports** (`src/client/voice/ports.ts`):
  - `AudioRecorder` and a session-shaped `SpeechToTextEngine`;
  - `VoiceError`, with a user-facing message for each failure: microphone blocked, no microphone, nothing heard, no network, unsupported;
  - `pickSpeechToText`, which returns the first engine the browser supports or explains why voice input is unavailable.
- **Engines:**
  - `MediaRecorderAudioRecorder`: getUserMedia and MediaRecorder, with a Web Audio input level. Every microphone track is stopped when recording stops.
  - `BrowserSpeechToText`: the Web Speech API, listening continuously with interim results.
  - `main.tsx` creates both and passes them in through `VoiceEnginesProvider`.
- **Push-to-talk** is a pure reducer (`push-to-talk.ts`) driven by `usePushToTalk`. A release before the microphone opens counts as a tap and shows a "hold" hint. Escape cancels. Unmounting always closes the microphone.
- **The composer** has a round hold-to-talk button with a level bar. You can hold it with the pointer, with Space or Enter while it has focus, or with the Space bar anywhere that isn't a control.
  - A status line announces the state.
  - The words heard so far appear as you speak but aren't announced.
  - Letting go sends the transcript. If auto-send is off, or text is already typed, it lands in the box to edit.
- **Voice settings tab:**
  - names the engine in use, or why voice input is unavailable;
  - adds the "Send what I say as soon as I let go" switch, a new `voice_auto_send` user setting (migration `0005`).

### Key Decisions & Trade-offs
- **One client port for streaming and batch recognition.** The session shape (`start` returns `stop` and `abort`, with results through handlers) covers the Web Speech API now and a record-then-upload server engine in S14. The voice controls won't change.
- **The recorder also runs alongside browser recognition.** The Web Speech API doesn't expose the audio. Opening the microphone ourselves gives a clear permission error and a live level meter, and S14 can reuse the same recording.
- **Hold to talk, not toggle.** It matches the story and stops the microphone being left open by accident. Escape and leaving the page both cancel.
- **The microphone is off while a reply streams.** Talking over Jarvis (barge-in) belongs to the pipeline slices.

### Gotchas / Friction
- Role names match as substrings in Playwright, so `name: "Conversation"` also matched the "Conversation history" list. The check now uses `exact: true`.
- The composer added a second `status` region, so a chat test that took the only status on the page now looks for the announcement among all of them.

### Verification
- Gate green. New tests:
  - the reducer's transitions;
  - both engines against fakes: result ordering, error mapping, start failure, abort, microphone release;
  - the composer flows: hold, Space, Enter on the button, Escape, tap, blocked microphone, unavailable recognition, streaming, unmount, axe;
  - the Voice settings tab and the `voiceAutoSend` route;
  - a new architecture rule that features never import a voice engine.
- Mutation checks, each restored afterwards:
  - Removing the track stop fails the microphone-release test.
  - Removing the unmount cleanup fails the unmount test.
  - A feature importing an engine fails the architecture test.
- `pnpm app:audit` passed in real Chrome with the fake microphone. It covered:
  - holding the button opens the microphone;
  - interim words show, and the level meter moves;
  - letting go sends the transcript and Jarvis replies;
  - the microphone tracks end;
  - the Space bar works;
  - with auto-send off, the transcript waits in the box;
  - axe while listening and on the Voice tab.
- Not yet tried with a real microphone and real recognition. Headless Chrome has no speech service (see Known Gaps).

### Next Up
- **S14:** server STT engines (OpenAI, Groq Whisper, Workers AI), the fallback for browsers without built-in recognition.

## Entry #025 — S14: Server STT Engines (OpenAI, Groq Whisper, Workers AI) (#25)
**Date:** 2026-12-16 | **Slice(s):** `S14` | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **A Worker `SpeechToText` port** (`src/shared/ports/speech.ts`), with `SpeechError` for failures that are safe to show. Three adapters implement it:
  - **OpenAI-compatible** (`/audio/transcriptions`): OpenAI's `gpt-4o-mini-transcribe`, `gpt-4o-transcribe` and `whisper-1`, and Groq's `whisper-large-v3-turbo` and `whisper-large-v3`. Whisper models are asked for `verbose_json`, so language and duration come back.
  - **Workers AI** (`@cf/openai/whisper-large-v3-turbo`) through a new `AI` binding: no key.
- **A `SpeechEngineRegistry`** over a shared engine list (`src/shared/speech/stt-engines.ts`). Voice settings render from the same list.
- **`POST /api/stt`:**
  - The body is the recording itself: webm, ogg, wav, mp4 (Safari) or mp3, up to 10 MB, read with a hard cap whatever `Content-Length` claims.
  - It transcribes with the user's saved engine, connection, model and language, and returns `text`, `language`, `durationSec` and `engine`. Nothing is stored.
  - With the browser engine chosen, the server falls back to Workers AI.
- **New settings** (migration `0006`): `sttEngine`, `sttConnectionId`, `sttModel` and `sttLanguage`. Saving checks that the connection is the caller's own server connection, of the engine's provider. Deleting the connection clears the setting.
- **Client `ServerSpeechToText` engine:** it records while you hold, then uploads when you let go. It's used when a server engine is chosen, and as the fallback in browsers with no recognition of their own (Firefox). Errors show the server's own message, for example "Choose your OpenAI connection…".
- **Voice settings:**
  - the engine as radio buttons, with descriptions; engines missing their connection are disabled, with a link to add one;
  - the connection and model;
  - the language, as a BCP 47 tag for browsers, sent to Whisper as ISO 639-1;
  - auto-send.

### Key Decisions & Trade-offs
- **The server reads the engine from settings.** The client doesn't send it with each request, so one upload route covers every engine and a request can't choose someone else's connection.
- **Raw body, not multipart.** One recording per request needs no form parsing, and the size cap is enforced while streaming.
- **A browser preference falls back to the server, not to an error.** "Unsupported browsers fall back to server STT" now holds with no setup, because Workers AI needs no key.
- **Fixtures follow each provider's documented response shape.** They aren't captured from live calls; the real Workers AI round trip below covers the live side for the keyless engine.

### Gotchas / Friction
- Drizzle generated the new `stt_connection_id` foreign key without `ON DELETE set null`, as it did for `0003`. It was added by hand, and a test deletes the connection and checks the setting clears.
- BUG-019: Voice settings controls snapped back until the optimistic update landed. Fixed with a local draft. Real Chrome caught it; the jsdom tests now assert right after the click.
- The audit's Space-bar step was flaky. It pressed Space while the previous reply was still streaming, and the microphone is off then. The audit now waits for the reply to finish.

### Verification
- Gate green. The shared `SpeechToText` contract runs against OpenAI (json and verbose), Groq and Workers AI. It checks:
  - the transcript, with ISO language and duration;
  - that the whole recording is sent, with the language only when set;
  - that empty speech gives empty text;
  - that failures map to safe errors that never contain the key;
  - that aborting rejects with an AbortError.
- Route tests cover sign-in, content types, the size cap, the Workers AI fallback, OpenAI with the user's key (never echoed), a rejected key mapping to 502, a missing or deleted connection, and IDOR, wrong-provider and browser-connection refusals.
- Mutation checks:
  - removing the owner condition from the connection check fails the IDOR test;
  - removing the size cap fails both cap tests.
- `pnpm app:audit` passed twice in a row in real Chrome:
  - choosing Workers AI and a language;
  - the recording uploaded from the real MediaRecorder (`audio/webm;codecs=opus`) and the transcript sent;
  - a real, unstubbed round trip in which Workers AI accepted Chrome's recording and answered 200.

  Whisper heard "You" in the fake device's tone; see Known Gaps.

### Next Up
- **S15:** browser TTS and spoken replies.

## Entry #026 — S15: Browser TTS & Spoken Replies (#26)
**Date:** 2026-12-16 | **Slice(s):** `S15` | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **`toSpeakable()` and `splitForSpeech()`** (`src/shared/speech/speakable.ts`), both pure.
  - `toSpeakable` turns Markdown into words worth saying:
    - code blocks become "The code is on screen.";
    - links are read by their text, images by their description, and bare URLs as "a link";
    - list items, headings and table rows become separate phrases;
    - emphasis, quote markers, HTML and rules are dropped.
  - `splitForSpeech` cuts text into pieces of at most 180 characters at sentence ends, then commas, then spaces, because Chrome stops long utterances after about 15 seconds.
- **A client `TextToSpeechEngine` port**, with `BrowserTextToSpeech` on `speechSynthesis`.
  - It waits for Chrome's late voice list and speaks piece by piece with the chosen voice, rate and pitch (clamped).
  - Aborting stops it; being interrupted isn't treated as a failure.
- **`SpeakerProvider`:** one reply is read at a time, with the user's settings. It stops when you leave the conversation.
  - Each reply gets a **Read aloud / Stop reading** button.
  - **Auto-speak** has three choices: never, when I asked by voice (the default), or always.
  - **Starting to talk stops the reading** (a first barge-in).
- **Voice settings → Spoken replies:**
  - when to read replies aloud;
  - the voice, listed by language and marked when online;
  - speed and pitch sliders that save once, when released;
  - a preview button.
  - New settings `ttsAutoSpeak`, `ttsVoice`, `ttsRate` and `ttsPitch` (migration `0007`).
- Checkboxes, radios and sliders now use the app's accent colour.

### Key Decisions & Trade-offs
- **"When I asked by voice" is the default.** Replies are spoken when the conversation is already spoken, and stay quiet when you type. Nobody gets surprise audio at a desk, and voice users need no setup.
- **Speak after the reply finishes, for now.** Speaking while the model is still writing needs the sentence chunker and playback queue from S17. The port already takes `AbortSignal` and resolves on completion, so the queue can be built on it.
- **Sliders save on release.** Saving on every step would send dozens of requests while dragging.

### Gotchas / Friction
- `useToast` throws without a `ToastProvider`, and the chat panel is rendered without one in tests. An optional variant (`useOptionalToast`) covers components that may live outside it.
- The first barge-in mutation check didn't fail, because the sed pattern didn't match the reformatted line. It was redone against the actual line, and the test then failed as it should.

### Verification
- Gate green. New tests:
  - `toSpeakable` and `splitForSpeech`;
  - the `speechSynthesis` engine against a fake: the voice list arriving late, pieces in order with the voice, rate and pitch applied, aborting, interrupted vs failed, unsupported;
  - spoken replies through the real chat panel: after voice, typed, always, never with Read aloud and Stop, barge-in, leaving stops speech, no engine;
  - the Spoken replies settings, including the slider saving once.
- Mutation checks:
  - removing the speaker's unmount cleanup fails "leaving the conversation stops speech";
  - removing the composer's voice-start hook fails the barge-in test.
- `pnpm app:audit` passed in real Chrome, with a recording `speechSynthesis` because headless Chrome is silent:
  - after a spoken question the reply is read aloud without Markdown symbols;
  - pressing Space to talk cancels the reading;
  - the voice preview speaks with the chosen voice;
  - axe passes on the new settings.

### Next Up
- **S16:** server TTS engines (OpenAI, ElevenLabs, Workers AI), the voice picker and preview.

## Entry #027 — S16: Server TTS Engines (OpenAI, ElevenLabs, Workers AI) (#27)
**Date:** 2026-12-16 | **Slice(s):** `S16` | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **A shared `TextToSpeech` port** (`src/shared/ports/speech.ts`): `synthesize(text, {model, voice, speed}, signal)` returns an audio stream and its content type. There is also a `VoiceCatalog` port for providers whose voices are per account.
- **Three server adapters**, registered in the speech engine registry next to the S14 speech-to-text engines:
  - **OpenAI** (`/audio/speech`): models `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd`, nine voices, speed 0.5–2×.
  - **ElevenLabs** (`/text-to-speech/{voice}/stream`): Flash, Multilingual and Turbo models, the account's own voices (cloned ones included) fetched from `/voices`, speed 0.7–1.2×.
  - **Workers AI** (`@cf/deepgram/aura-1`): twelve Aura voices with no API key. It is also the fallback when the browser can't speak.
  - All three stream the provider's MP3 straight back through the Worker, refuse redirects, time out after 30 s and map failures to the shared provider error kinds.
- **ElevenLabs as a connection kind.** It is voice-only (capability `tts`), with the `xi-api-key` header and a key test against `/voices`. It never appears as a chat choice.
- **Routes:**
  - `POST /api/tts` takes `{ text, voice? }` (1–4000 characters) and streams audio with `cache-control: no-store`. `voice` previews a voice without saving it.
  - `GET /api/tts/voices` lists the chosen engine's voices.
- **Settings** `ttsEngine`, `ttsConnectionId` and `ttsModel` (migration `0008`). Deleting the connection clears it.
- **A client `ServerTextToSpeech` engine.** It cuts a reply into 600-character pieces, fetches the next piece while the current one plays, and plays each through an `<audio>` element. Stopping aborts both the playback and the fetch.
- **Voice settings → Spoken replies** gains a **Voice engine** choice:
  - Engines that need a key are disabled until a connection exists, with an "add one" link.
  - Connection and model selects appear where they apply.
  - The voice list comes from the chosen engine.
  - The speed slider follows the engine's range and is hidden for Workers AI. Pitch is shown for browser voices only.
- **The speaker** reads replies with the engine chosen in settings, falling back to whichever one this browser supports.

### Key Decisions & Trade-offs
- **The server reads the voice and speed from the saved settings,** so a reply needs only its text. The optional `voice` exists for the preview, so trying a voice doesn't save it.
- **The ElevenLabs voice id is validated before it goes into the URL path** (`^[A-Za-z0-9]{8,64}$`). Voices from a fixed list must be one of that list, otherwise the engine's first voice is used. A browser voice name left over from another engine can't reach a provider.
- **Changing engine clears the saved voice and clamps the speed** to the new engine's range, because voices belong to one engine.
- **The voice list waits for the engine change to save.** The server lists the voices of the saved engine, so Voice settings fetch the list only once no engine or connection change is pending.
- **Pieces of 600 characters, fetched one ahead.** The first audio arrives sooner than it would for the whole reply, and there are no gaps between pieces. Real sentence-by-sentence streaming while the model writes is S17.

### Gotchas / Friction
- Adding a voice-only provider kind broke the chat and model-catalogue contract loops, which assumed every kind can chat. They now loop over the kinds with that capability, and a test pins which kinds have factories.
- Biome couldn't read a file that a Python edit had written in the Windows code page (an ellipsis became byte `0x85`). Files are now written as UTF-8 explicitly.
- `new Response(uint8Array)` fails the worker typecheck with TypeScript's `ArrayBufferLike` typing; the test helpers narrow it.
- Both radio groups now say "This browser" and "Workers AI", so the tests and the audit find radios within their group ("Speech-to-text" or "Voice engine").

### Verification
- Gate green: 655 tests. New tests:
  - a shared text-to-speech contract suite run against OpenAI, ElevenLabs and Workers AI (request shape, key header, audio passthrough, error kinds, no redirects, abort);
  - the ElevenLabs voice-id refusal and voice catalogue, and Workers AI's stream, bytes and base64 outputs;
  - the routes: sign-in, text length, the keyless default, OpenAI with the saved voice, speed and model, the preview override, `no_voice`, `no_connection`, a rejected key as a 502 without the key;
  - settings: IDOR, the wrong provider, and clearing when the connection is deleted;
  - the client engine: pieces in order fetched one ahead, the saved voice by default, abort, error messages, voices;
  - Voice settings: engines, connection, model, voices, speed range, pitch only for the browser, preview, fallback;
  - the speaker choosing the preferred engine.
- Mutation checks:
  - disabling the ElevenLabs voice-id check fails the injection test;
  - dropping the owner condition from the connection check fails the IDOR test;
  - ignoring the engine preference fails the speaker test.
- `pnpm app:audit` passed in real Chrome. It includes a **real Workers AI round trip**: choosing Aura's Athena voice and pressing Preview returned 24,921 bytes of `audio/mpeg` from Deepgram Aura through the Worker. axe passes with a server voice engine chosen.
- OpenAI and ElevenLabs are covered by the contract suite against faked providers. With a real key they are tried by hand.

### Next Up
- **S17:** the streaming speech pipeline. Sentences are spoken while the reply is still being written, through one playback queue with time-to-first-audio measured.

## Entry #028 — S17: Streaming Speech Pipeline (#28)
**Date:** 2026-12-16 | **Slice(s):** `S17` | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **`SentenceChunker`** (`src/shared/speech/sentence-chunker.ts`) is pure and fed the reply's Markdown as it streams. It returns each sentence, already speakable, as soon as the whitespace after it arrives. It knows that:
  - abbreviations (Dr., e.g., etc.), initials, decimals (3.14) and list numbers ("1. ") don't end a sentence;
  - a line break ends a list item, heading or table row;
  - a fenced code block becomes one "The code is on screen." note once the block closes, and dots inside it are ignored;
  - inline code and link Markdown are never split;
  - a sentence with no full stop is cut at a comma or space after 320 characters.
- **`SpeechQueue`** (`src/client/voice/speech-queue.ts`) plays sentences in order as they arrive and gets the next two ready while one plays. It is cancellable and reports a failure once. Engines that can't prepare ahead are queued through `speak`.
- **The client TTS port gains two optional methods:**
  - `prepare(text)` returns a `SpeechClip` that has been fetched and decoded but not played;
  - `unlock()` is called from a click or key press.
- **Server voices play through Web Audio.** One `AudioContext` is resumed when you send, press the microphone or click Read aloud. Each clip is scheduled at the exact end time of the one before it, and the queue is handed the next clip 120 ms early so it can be scheduled on time. Sentences play back to back with no gap. Browsers without Web Audio fall back to an `<audio>` element.
- **The speaker reads replies while they stream.** The chat panel feeds it the growing reply and ends it when the reply is done.
  - Stopping the reply silences it at once.
  - Talking (barge-in) and leaving the conversation also stop it.
  - Read aloud goes through the same sentence pipeline.
- **Time to first audio** is measured from sending to the first sentence starting. It is logged to the console per turn and shown with the reply ("first audio 531 ms").
- **The sentence being spoken is highlighted** in the reply with the CSS Custom Highlight API. A pure finder matches the spoken text to the rendered text on letters and digits only, and moves forward through repeated sentences.

### Key Decisions & Trade-offs
- **The chunker runs on raw Markdown, then reuses `toSpeakable` on each complete piece.** Splitting the Markdown first keeps code fences, links and inline code whole, so the S15 cleaning rules apply unchanged.
- **Hand over before a clip ends, not when it ends.** Waiting for `onended` and then starting the next buffer leaves an audible hop. Scheduling at the previous clip's end time needs the next clip in hand a moment before. The abort listener stays until the clip really ends, so stopping still silences its final moment.
- **Highlight without touching the DOM.** The reply is sanitised HTML set with `dangerouslySetInnerHTML`. Wrapping a sentence in a `<mark>` would mean re-parsing or mutating it on every render. A `Highlight` range paints over it and goes away when cleared.
- **The first sentence is not merged with the next.** A short opening ("Sure.") is the fastest possible first audio.
- **Stop cancels speech in the panel itself,** without waiting for the stream to report that it stopped. A stalled stream could otherwise keep talking for seconds.

### Gotchas / Friction
- The jsdom test for "Stop" passed only once the stream ended, because a gated test stream didn't see the abort. That exposed a real delay: speech was cancelled only when the reply's status changed. Stop now cancels speech directly.
- The first lookahead test expected sentence N+2 to be prepared with a lookahead of 1. The queue was right and the test was wrong.
- In the chunker, "no." counts as an abbreviation ("No. 5"), which caught out a boundary test that used "no." as an ordinary word.

### Verification
- Gate green: 679 tests. New tests:
  - the chunker, including the same output whatever the delta sizes, abbreviations, initials, decimals, list numbers, code blocks open and closed, inline code, links, long sentences and symbol-only input;
  - the queue: lookahead, waiting for sentences that haven't arrived, cancel, failure, engines without prepare;
  - Web Audio scheduling: the next clip starts at the previous clip's end, stop, unlock, the element fallback;
  - the server engine's `prepare`;
  - the highlight finder;
  - through the real chat panel: speech starting mid-stream, Stop silencing speech, time to first audio shown, the highlight moving sentence to sentence.
- Mutation checks:
  - preparing only the current sentence (no lookahead) fails the queue tests;
  - removing the immediate stop fails "stopping the reply stops the speech too";
  - removing the abbreviation check fails the chunker tests.
- `pnpm app:audit` passed in real Chrome:
  - the reply is spoken sentence by sentence;
  - Chrome's `CSS.highlights` held exactly the sentence being spoken;
  - time to first audio was shown.
  - A **real streaming round trip through Workers AI**: the first sentence went to Deepgram Aura on its own, and time to first audio was **531 ms**, against the 1.5 s target, which the audit now enforces.
- Hearing it on real speakers is a manual check, as before.

### Metrics (voice slices)
- Time to first audio: 531 ms (local dev, fake fast model, Workers AI Aura voice, Chrome).

### Next Up
- **Wave 2 close-out:** production migrations 0005–0008, deploy, the live audit, the Stage 3 gate and retrospective, the snapshot and the site.

## Entry #029 — Wave 2 Close-Out: Voice Live, Verified and Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 2 close-out (S13–S17) | **Wave:** Wave 2 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 2.**
  - Migrations `0005`–`0008` were applied to the remote D1: voice auto-send, speech-to-text settings, spoken replies and server voices.
  - `main` was deployed to <https://jarvis.tomtarpeydev.workers.dev> with the Workers AI binding, and `pnpm smoke --url` passes.
- **The live app passed `pnpm app:audit --url`** in real Chrome (39 checks, axe on every screen). The voice part of the audit needs the local fake chat provider, which a deployed Worker cannot reach, so it ran against local dev in each slice.
- **Speech checked on production through the API with a throwaway account:**
  - saving every new voice setting returned them intact, which shows the new columns exist;
  - `GET /api/tts/voices` listed the 12 Aura voices;
  - `POST /api/tts` returned 7,210 bytes of `audio/mpeg` from Workers AI in 576 ms for a full sentence;
  - an anonymous call got 401.
- Every throwaway account was deleted from the production D1. Child rows cascade, and users, sessions, settings, connections and conversations all count zero.

### Stage 3 exit gate (Voice Assistant, MVP-2)
- [x] **Push-to-talk to a spoken reply works with browser engines.** In real Chrome (`app:audit`), the browser's recognition is scripted (headless Chrome has no speech service) and speech is a recording `speechSynthesis`. Holding the button or Space, letting go, getting the reply and hearing it read sentence by sentence all pass, along with barge-in.
- [x] **The same with server engines.** Whisper on Workers AI transcribed Chrome's real `audio/webm;codecs=opus` recording (S14). Deepgram Aura on Workers AI spoke replies (S16), and spoke them while they streamed (S17). Both were real calls, locally and on production. OpenAI, Groq and ElevenLabs pass the shared engine contract suites, and are tried by hand with the owner's own keys.
- [x] **Time to first audio is logged and under target with a fast model:** 531 ms with Workers AI voices against the 1.5 s target, measured per turn, shown with the reply and enforced by the audit.
- [ ] **Real microphone and speakers.** Not possible from automation. This is the owner's first manual check: hold the mic, ask something, hear the answer.

### Retrospective
- **What went well:**
  - The Wave 1 action paid off. A real-Chrome check with fake media devices on every voice slice caught the role-name clash between the two radio groups, the Space-key timing and the barge-in wiring before merge.
  - The shared engine contract suites made adding OpenAI, ElevenLabs and Workers AI speech mechanical.
  - Keyless Workers AI made a real round trip possible in every audit.
- **What hurt:**
  - Controlled settings inputs lagged behind optimistic updates (BUG-019).
  - A gated test stream exposed that Stop only silenced speech after the stream wound down.
  - A Python edit wrote a file in the Windows code page.
  - Each of these was a timing or tooling detail that jsdom alone wouldn't show.
- **Change for Wave 3:** the conversational loop (state machine, VAD, barge-in, wake word) is all timing. Each slice should get a pure state machine or reducer with exhaustive transition tests first, then the real-Chrome check, and measure CPU where audio runs continuously (RISK-17).

### Decisions waiting on the owner
- Close sign-up (`SIGNUP_OPEN=false`) once the owner has created an account (RISK-20). Production currently has no users.
- Whether to make the `Jarvis delivery` board public.
- Nobody holds a copy of the production `VAULT_KEY` (see Known Gaps).

### Next Up
- **Wave 3 — Conversational Voice Loop**, starting with **S18: Voice Session State Machine & Orb UI (#29)**.

## Entry #030 — S18: Voice Session State Machine & Orb UI (#29)
**Date:** 2026-12-16 | **Slice(s):** `S18` | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **A pure `voiceSession` reducer** (`src/client/voice/voice-session.ts`) for the whole turn.
  - The phases are `idle → listening → transcribing → thinking → speaking → idle`, plus `error`.
  - It is driven by ten events: listen, release, transcribed, turn, speech, quiet, reply-end, cancel, fail and dismiss.
  - Every event is tested from every state.
  - Two rules worth noting:
    - speech never takes the floor from a user who is talking;
    - a finished reply whose speech hasn't started yet stays "thinking" until the speech starts or turns out to be empty.
- **`VoiceSessionController`** (`src/client/voice/session-controller.ts`) is a plain class with injected ports and no engine imports.
  - It drives the recorder and speech-to-text engine itself. That logic used to live in `usePushToTalk`.
  - The chat and the speaker report to it: a turn started, a sentence started, speech ended, the reply ended.
  - It keeps both reducers' state in one snapshot, which React reads with `useSyncExternalStore`.
  - `cancelTurn()` handles Escape: it closes the microphone while listening, and stops the reply (or just its speech) while thinking or speaking.
- **`usePushToTalk` keeps its API** but now runs on the conversation's shared controller, provided by the chat panel. On its own, the composer creates a controller of its own. All the S13 push-to-talk tests pass unchanged.
- **The orb.**
  - Its colour shows the phase. It swells with the microphone level while listening and with the voice while speaking: server voices are measured through a Web Audio `AnalyserNode` that all playback goes through, and browser voices, which can't be measured, get a gentle pulse.
  - It breathes while thinking or transcribing.
  - With `prefers-reduced-motion` it only changes colour: no animation frames run and the CSS stops every transform.
- **Live captions** next to the orb:
  - your words as they are heard;
  - what you said, while Jarvis thinks and speaks;
  - the sentence Jarvis is saying.
  - The status line says "Thinking… Escape stops the reply." or "Speaking. Escape stops, or hold to talk to interrupt."

### Key Decisions & Trade-offs
- **The orb and captions sit in the composer's status area, not in a full-screen view.** They are where the eyes already are while talking. A dedicated hands-free view can come with S19.
- **Captions are `aria-hidden`.** Screen readers already get every word from the conversation and the status line. Announcing each sentence again would talk over the voice.
- **The controller learns about the reply and the speech; it doesn't own them.** The chat panel keeps the S17 streaming speech logic and reports what happens. This keeps `useChat` and the speaker free of voice-session knowledge and the controller free of React.
- **The orb's level is read in an animation-frame loop** that writes a CSS variable, not through React state. Following the voice never re-renders the conversation.

### Gotchas / Friction
- `Array.prototype.findLast` isn't in the app's TypeScript library target. Vitest ran it happily, and only the gate's typecheck caught it.

### Verification
- Gate green. New tests:
  - the reducer, with every event from every state;
  - the controller over fake ports: a full spoken turn through every phase, a typed turn, Escape in each phase, barge-in, a refused microphone, silence, a tap, no engine;
  - the orb: follows the level, pulses for browser voices, still while thinking, no animation frames with reduced motion;
  - through the real chat panel: thinking, then speaking with both captions, axe, Escape stops speech and returns to idle; listening shows the orb.
- Mutation checks:
  - removing Escape's `cancelTurn` fails the chat panel test;
  - letting speech take the floor while the user talks fails the reducer and controller tests.
- `pnpm app:audit` passed in real Chrome:
  - the orb shows listening;
  - captions show both sides while Jarvis speaks;
  - axe passes while speaking;
  - with reduced motion emulated the orb's transform is `none`;
  - Escape stops the speech and the orb returns to rest.

### Next Up
- **S19:** hands-free mode with voice activity detection.

## Entry #031 — S19: Hands-Free Mode with Voice Activity Detection (#30)
**Date:** 2026-12-16 | **Slice(s):** `S19` | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **A `VoiceActivityDetector` port** with two adapters:
  - **Silero** (`@ricky0123/vad-web`, the v5 model, ONNX in WebAssembly) listens to the recorder's own stream. It runs single-threaded, so it needs no cross-origin isolation, and it never stops the recorder's tracks. It is loaded on first use as a separate 434 KB chunk.
  - **Loudness** is a pure `energyVad` step function: speech after 200 ms above the threshold, and the end after the chosen pause. The threshold rises with the room's noise floor. It is the fallback when Silero can't load, and the "lighter" choice in settings.
- **Hands-free mode in `VoiceSessionController`:**
  - Turning it on opens the microphone and speech-to-text and starts the first detector that loads.
  - Once speech has been heard, a pause ends the turn exactly like letting go of the button, and the message is always sent.
  - It re-arms only when the session is back at idle, so the microphone is closed while Jarvis thinks and speaks.
  - If nothing is heard, it listens again quietly. A refused microphone leaves hands-free with the reason.
  - Thirty seconds with no speech starts afresh, so silent audio isn't kept.
  - Escape while listening leaves hands-free. Escape while Jarvis speaks stops it, and listening resumes.
- **A Hands-free toggle** (`aria-pressed`) next to the talk button, with its own status lines: "Hands-free: just talk", "Hearing you… pause to send." and "Listening resumes when Jarvis has finished."
- **Voice settings → Hands-free:**
  - the pause that ends what you say (0.5–3 s, default 0.9 s);
  - the detector: the speech model, or loudness only.
  - Migration `0009` adds `voice_silence_ms` and `vad_engine`.
- **Capture** asks for echo cancellation, noise suppression and auto gain.
- **Model assets.** A Vite plugin serves the model, the worklet and the ONNX runtime from `node_modules` in dev. In a build it emits them under `/vad/<version>/`, which `public/_headers` caches for a year (`immutable`). Every file is well under the 25 MiB static asset limit; the largest is the 14.8 MB wasm.

### Key Decisions & Trade-offs
- **Hands-free reuses push-to-talk:** arming is a press, and the end of speech is a release. Every engine, the transcript handling and the barge-in hook work unchanged, and the turn looks the same to the chat and the orb.
- **The detector decides when the turn ends, not when it starts.** The recogniser has to be running before you speak, or it loses the first word. So the microphone and speech-to-text open when hands-free arms, and the detector only marks speech and its end.
- **The mode is not saved.** Reopening the app never opens the microphone by itself. Hands-free is turned on each time, on purpose (RISK-12).
- **One ONNX thread.** Multithreaded WebAssembly needs `SharedArrayBuffer` and cross-origin isolation headers, which would affect the whole app. One thread is plenty for a 30 ms frame.

### Gotchas / Friction
- MicVAD's default `pauseStream` stops every track of the stream it's given. That would have killed the recorder mid-turn. It's overridden with a no-op, and a test checks the shared track is never stopped (mutation-checked).
- Escape while listening called the plain `cancel()`, so hands-free immediately listened again. The composer test caught it, and Escape now goes through `cancelTurn()`.
- The new conversation was titled "Hands-free hello", so its Rename and Delete buttons also matched the role name "Hands-free". The audit locator is now exact.

### Verification
- Gate green: 720 tests. New tests:
  - the loudness detector: start, end, clicks, pauses inside speech, a noisy room, the silence setting;
  - both adapters (Silero against a mocked vad-web: options, one thread, the shared stream left alone, failure);
  - the controller in hands-free mode: a full loop with the microphone closed while Jarvis speaks, speech end before speech, a released button, no speech, a refused microphone, the detector fallback, no detector, Escape, turning it off, the 30-second reset;
  - the composer toggle and status lines, sending with auto-send off, axe;
  - the settings;
  - the assets' size limit and cache header.
- Mutation checks:
  - re-arming while Jarvis speaks fails the controller test;
  - letting Silero stop the stream's tracks fails the adapter test.
- `pnpm app:audit` passed in real Chrome with **Silero on real speech**. Workers AI spoke a sentence, and the page's microphone played it looped with pauses:
  - Silero heard it start and stop, and the pause sent the message;
  - the model and runtime loaded from `/vad/` with year-long caching;
  - the microphone had no live tracks while Jarvis spoke;
  - after Escape stopped the speech, listening resumed by itself;
  - axe passed while listening hands-free;
  - Escape left hands-free and released the microphone.
- A real microphone in a real room is the owner's manual check.

### Next Up
- **S20:** barge-in, so you can interrupt Jarvis by speaking.

## Entry #032 — S20: Barge-In (Interrupt Jarvis by Speaking) (#31)
**Date:** 2026-12-16 | **Slice(s):** `S20` | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **A listening-only microphone while Jarvis speaks.** With hands-free and barge-in on, `VoiceSessionController` opens the microphone and the speech detector, but not speech-to-text, when the first sentence starts playing. It closes again when Jarvis finishes, and normal hands-free listening takes over.
- **A false-trigger guard.** Speech must last `BARGE_IN_MIN_MS` (400 ms) to interrupt. If speech ends sooner it was a click, a cough or an echo of Jarvis, and nothing happens.
- **Interrupting:** once the guard passes:
  1. the chat stream is aborted (end to end, as with Stop);
  2. the speech queue is cancelled;
  3. the session moves to listening through a new `interrupt` event;
  4. speech-to-text joins the microphone that is already open.

  The pause after the user's words sends them as the next turn.
- **The recording starts with the user.** A new `AudioRecorder.restart()` drops what was recorded so far and records afresh on the same open microphone the moment speech starts. Server speech-to-text never hears Jarvis's voice and keeps the user's first words.
- **Only what was said is kept.**
  - `SentenceChunker` now reports where each sentence ends in the reply's Markdown (`pushSpans`, `flushSpans`).
  - The speaker tracks how far the reply had been spoken (`spokenUpTo`): to the end of the sentence that was playing.
  - `useChat.interrupt` shortens the reply on screen and marks it stopped.
  - `PATCH /api/conversations/:id/last-reply` saves the shorter text, so the next turn's history matches what the user heard.
- **Voice settings → Hands-free → "Interrupt Jarvis by speaking"**, off by default, with a headphones warning. Migration `0010` adds `barge_in`.

### Key Decisions & Trade-offs
- **Off by default, and only in hands-free.** Without headphones, Jarvis can hear itself. Push-to-talk already interrupts: pressing the button stops the speech.
- **Detector only until the guard passes.** While Jarvis speaks, nothing goes to a speech service. This keeps the privacy rule from S19 (RISK-12): no recognition before speech.
- **The reply keeps the sentence that was playing.** Cutting mid-sentence would need word timings that browser voices don't give. The sentence the user heard begin is what they would expect to see.
- **The server only lets a reply get shorter.** The trim endpoint accepts only the start of the stored reply. A page can cut what Jarvis said but can't put words in its mouth.
- **Retry rather than reorder.** The page retries the trim while the reply is still being saved (BUG-021). This is simpler than handing message ids to the page before the reply exists.

### Gotchas / Friction
- S19's merge command marked #30 Done even though CI had failed. It is now logged as BUG-020, and the success-gated merge is part of the loop.
- A redundant phase check in `barge()` survived its mutation test, because cancelling the listening-only microphone already invalidates the timer. The check was removed rather than kept untested.
- The audit's new step reused the names `said` and `cancelsBefore` from S15's step in the same scope, which Biome caught.

### Verification
- Gate green: 740 tests. New tests:
  - the reducer: `interrupt` from every state, and speech after an interrupt can't take the floor back;
  - the controller:
    - no speech-to-text while monitoring;
    - interrupting after exactly 400 ms, but not at 399;
    - a short sound ignored;
    - Jarvis finishing uninterrupted;
    - speech that began as Jarvis went quiet;
    - barge-in off, and hands-free off;
    - the button taking over;
  - the recorder restart;
  - chunker spans, including code blocks, links and long text;
  - the trim client's retries;
  - the trim route: shortening, refusing non-prefixes, `no_reply` before the save, IDOR, validation;
  - the settings checkbox;
  - through the real chat panel: talking over the second sentence stops the stream and the speech, keeps two of three sentences, saves them, then sends the new words, with axe passing.
- Mutation checks:
  - removing the guard's timer reset fails the short-sound test;
  - dropping the prefix check, or the ownership check, fails the route tests;
  - keeping the whole reply, or tracking the last queued sentence instead of the playing one, fails the chat panel test;
  - skipping the recorder restart fails the controller test.
- `pnpm app:audit` passed in real Chrome, with Silero on real speech fed to the listening microphone:
  - the microphone is live while Jarvis speaks;
  - Jarvis is cut off within its first sentence;
  - the trim request carries exactly `Hello from the **fake** provider.`;
  - the pause sends the new words;
  - axe passes;
  - turning hands-free off closes the microphone;
  - after a reload the reply holds only what was said, marked stopped.
- Real speakers in a real room (the echo case) are the owner's manual check.

### Next Up
- **S21:** wake word ("Hey Jarvis") on-device.

## Entry #033 — S21: Wake Word ("Hey Jarvis") (#32)
**Date:** 2026-12-16 | **Slice(s):** `S21` | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **A `WakeWordDetector` port** with one adapter, openWakeWord's `hey_jarvis` model, running fully on this device:
  - **the tap:** an AudioWorklet resamples the microphone to 16 kHz with a box filter, then posts 80 ms chunks straight to a Web Worker through a `MessagePort`, so audio never passes through the page's main thread;
  - **the worker:** it loads the ONNX runtime single-threaded, reusing the WebAssembly already served under `/vad/`, plus the three models. It sends back only "ready", "wake", "stats" and "error".
- **A pure `WakeWordPipeline`** holds openWakeWord's streaming windows:
  - the melspectrogram of each chunk plus the 30 ms before it;
  - 76 mel frames per embedding;
  - 16 embeddings per score;
  - a 2-second cooldown, so one "Hey Jarvis" fires once.
- **Hands-free with the wake word.** At idle, hands-free opens the microphone for the detector only: nothing is recorded (new `record: false`) and nothing is recognised. On "Hey Jarvis":
  1. an earcon plays (two short Web Audio tones);
  2. the recording starts;
  3. the normal hands-free turn runs on the same microphone.

  After the reply it waits for the wake word again. Holding the button still works at any time. Escape, or turning hands-free off, stops it.
- **A "Mic on" badge** whenever the microphone is open: talking, hands-free, barge-in or waiting for the wake word. The status line says how it is listening: "Say “Hey Jarvis” to start. Heard on this device only; nothing is sent until then."
- **Voice settings → Hands-free:**
  - "Wait for “Hey Jarvis” before listening", off by default and disabled where the browser can't run it;
  - a sensitivity slider (0.1–0.9, mapped to the score threshold).
  - Migration `0011` adds `wake_word` and `wake_sensitivity`.
- **The models** (3.6 MB) are vendored unchanged from openWakeWord v0.5.1 under `/wake/v0.5.1/`, cached for a year. Their checksums are tested, and they carry a licence note.

### Key Decisions & Trade-offs
- **The wake word is part of hands-free, not a separate mode.** It changes only what idle means: wait for the name instead of listening straight away. Barge-in, the pause that sends, and Escape all work as before.
- **Nothing is recorded before the wake word.** The microphone opens with `record: false`, and the recording starts on the wake. Push-to-talk and barge-in already used restart, so one mechanism serves all three.
- **Reuse the runtime's WebAssembly.** The worker points the ONNX runtime at the 14.8 MB wasm Silero already loads, and a Vite plugin stops a second copy being built (BUG-022).
- **No pause in hidden tabs.** At 4% of one core, "Hey Jarvis" working while another window has focus seemed worth it (RISK-17).
- **Licence.** The pre-trained models are CC BY-NC-SA 4.0, which suits a personal project. Commercial use would need our own model (Known Gaps).

### Gotchas / Friction
- openWakeWord feeds its models 16-bit sample values, not −1…1, and adds `x / 10 + 2` to the melspectrogram output. Running the real models in Node on a Windows-synthesised "Hey Jarvis" caught that before any browser work: the score was 0.998, and 0.000 for other speech.
- Biome's safe fixes turned the test's constructor fakes into arrow functions, which can't be constructed. The fakes are classes now.
- The level meter was bound to the press that opened the microphone. A microphone handed on would have gone quiet (BUG-023).

### Verification
- Gate green: 766 tests. New tests:
  - the pipeline over fake models: context, scaling, windows, cooldown, threshold;
  - **the real `hey_jarvis` model** on committed synthetic audio: wakes once for "Hey Jarvis", not for other speech;
  - the resampler;
  - the worklet source run as a worklet;
  - the worker: loading, wake, CPU stats, no audio in any message, a missing model;
  - the adapter: wiring, threshold, stop, errors;
  - the earcon;
  - the controller: waiting with nothing recorded or recognised, wake, the next wait, Escape, off, late wakes ignored, the button taking over, a failed detector;
  - the composer: no `fetch` and no recogniser while waiting, the "Mic on" badge, wake to send, Escape;
  - the settings;
  - the assets: checksums, licence, cache header, and no duplicate wasm.
- Mutation checks:
  - recording while waiting fails the controller and composer tests;
  - skipping the wake word fails five tests;
  - acting on a late wake fails;
  - the worker posting audio fails;
  - the adapter waking after stop fails;
  - no cooldown fails.
- `pnpm app:audit` passed in real Chrome:
  - axe passes on the settings and while waiting;
  - in 11 s of waiting there was no request to `/api` and no recogniser was created;
  - the worker measured 3.4 ms per 80 ms of audio (4% of one core);
  - the fake microphone's tone didn't wake it;
  - a Workers AI voice saying "Hey Jarvis! Turn on the kitchen lights" woke it, and the words after it were sent at the pause;
  - turning hands-free off released the microphone.
- A real voice in a real room, including false wakes over time, is the owner's manual check.

### Next Up
- **S22:** assistant profiles (persona, model and voice).

## Entry #034 — S22: Assistant Profiles (#33)
**Date:** 2026-12-16 | **Slice(s):** `S22` | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **Assistants.** An assistant is a named persona with its own instructions (the system prompt) and, optionally, its own:
  - temperature;
  - model (a connection and model id);
  - speech-to-text engine;
  - voice engine and voice;
  - wake word on or off.

  Anything left empty follows Settings → Providers and Voice. Migration `0012` adds the `assistants` table and `user_settings.assistant_id`, and records which assistant each conversation started with.
- **A default Jarvis** is created on first use from the built-in instructions, so every account has one. The last assistant can't be deleted.
- **One overlay, used on both sides.** `applyAssistant` puts an assistant on top of the user's settings. The chat, speech-to-text and speech routes use it on the server; the page uses it for the voice controls and for choosing where a turn runs. `personaOf` gives a turn its system prompt and temperature, for the Worker and for browser-direct turns (through `/turns`).
- **Routes** under `/api/assistants`:
  - list (with the active id);
  - create;
  - edit;
  - delete;
  - export (`GET /:id/export`, a `<name>.jarvis.json` download);
  - import (`POST /import`).
- **Conversations keep their assistant.** A new conversation starts with the active assistant (or an `assistantId` the caller owns). Later turns use the one it started with, even after switching. If that assistant is deleted, the conversation falls back to the active one.
- **Settings → Assistants**: a list with each assistant's model and voice at a glance, plus Use, Edit, Preview voice, Export and Delete. A dialog creates and edits; Import reads a file and says which connections had no match.
- **A quick switch on the main screen**, above the conversation. It names the conversation's own assistant when it differs from the active one, and the greeting says who you're talking to.

### Key Decisions & Trade-offs
- **Assistants override; they don't copy.** Null means "use my settings", so changing the default model or voice still reaches every assistant that didn't choose its own.
- **Exports are portable and safe.** Connections are described by provider and name, never by id, and no key or key hint is included. Import matches them among the importer's own connections, and anything unmatched is left to their settings.
- **Ownership on everything an assistant touches.** Its connections must be the caller's own and fit their use: chat-capable for the model, the engine's provider for speech. The same goes for the active `assistantId` in settings and a turn's `assistantId` (RISK-14).
- **The voice follows the active assistant.** Spoken replies, speech-to-text and the wake word use the assistant chosen on the main screen, not the conversation's. Carrying a per-conversation voice through the speaker wasn't worth it yet (Known Gaps).

### Gotchas / Friction
- drizzle-kit again left out `ON DELETE SET NULL` on an added foreign key (as in BUG-014); the migration was fixed by hand and checked.
- Creating an assistant before the list was ever read skipped the default Jarvis (BUG-024).
- A browser-direct default model could take a turn meant for a conversation's own assistant (BUG-025).
- The model picker's own form ended up nested inside the assistant form; only real Chrome said so (BUG-026).

### Verification
- Gate green: 787 tests. New tests:
  - routes: the default seeded first, create, edit, delete, keeping the last assistant;
  - IDOR on every route, on connections an assistant uses, on the active id in settings and on a turn's `assistantId`;
  - export without ids or keys, and import with unmatched connections;
  - the persona reaching the provider, a conversation keeping its assistant, and `/turns` returning the persona;
  - speech: an assistant's voice for `POST /api/tts` and its voice list;
  - the page: the list with axe, create with validation, the voice cleared on an engine change, Use, delete, import (including a bad file), preview through the assistant;
  - the quick switch with axe;
  - the overlay;
  - the active assistant's model deciding where a turn runs.
- Mutation checks:
  - each ownership check (chat connection, speech connection, settings `assistantId`, a turn's `assistantId`);
  - an export leaking a connection id;
  - deleting the last assistant;
  - the seed before create;
  - the voice kept on an engine change;
  - the overlay keeping another engine's voice model;
  - turn routing ignoring the assistant.

  All were caught.
- `pnpm app:audit` passed (123 checks) in real Chrome:
  - created "Audit Coder" with its own instructions, model and temperature; axe passes on the dialog and the list;
  - the export is named `Audit-Coder.jarvis.json`, names the connection by provider and carries no ids or keys;
  - switching from the main screen made it active, and the greeting showed its model;
  - the turn reached the provider with its instructions, `fake-model` and temperature 0.2;
  - after switching back to Jarvis, the same conversation still ran as Audit Coder and the switch named it;
  - deleting it left Jarvis, with no Delete offered for the last one.

### Next Up
- **Wave 3 close-out:** remote migrations 0009–0012, deploy, live audit and voice check, the Stage 4 gate and retrospective.

## Entry #035 — Wave 3 Close-Out: Hands-Free Jarvis Live, Verified and Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 3 close-out (S18–S22) | **Wave:** Wave 3 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 3.**
  - Migrations `0009`–`0012` were applied to the remote D1: hands-free, barge-in, the wake word and assistants.
  - `main` was deployed to <https://jarvis.tomtarpeydev.workers.dev>, and `pnpm smoke --url` passes.
- **The live app passed `pnpm app:audit --url`** in real Chrome (39 checks, axe on every screen). The voice and assistant parts need the local fake chat provider, which a deployed Worker can't reach, so they ran against local dev in each slice (123 checks for S22).
- **Wave 3 checked on production through the API** with a throwaway account (17 checks):
  - the hands-free, barge-in and wake word settings save, which shows `0009`–`0011` are in;
  - a new account gets the default Jarvis as its active assistant (`0012`);
  - an assistant with its own Aura voice is created and made active;
  - another user's connection or assistant is refused with 400;
  - the export has no ids and imports back;
  - `POST /api/tts` spoke with the active assistant's voice: 13,009 bytes of `audio/mpeg` in 618 ms;
  - the three wake word models are served with a one-year immutable cache;
  - another user's conversation can't be trimmed (404);
  - anonymous calls get 401.
- **The wake word on production in real Chrome.** The fake microphone played the committed "Hey Jarvis, what time is it?" recording:
  - production's worker, WebAssembly and models loaded and were waiting in 6.7 s on a cold cache;
  - it woke on "Hey Jarvis";
  - Workers AI transcribed the words after it as "What time is it?";
  - the turn went to `/api/chat`, which answered `no_model` because the throwaway account had no provider;
  - then it woke again on the next loop of the recording.
- Every throwaway account was deleted from the production D1. Users, sessions, settings, assistants, connections and conversations all count zero.

### Stage 4 exit gate (Hands-Free Jarvis, v0.1-beta)
- [x] **"Hey Jarvis" → question → spoken answer → interrupt → follow-up, with no keyboard.**
  - In real Chrome (`app:audit`, local), each part passed with real audio through the fake microphone:
    - a Workers AI voice saying "Hey Jarvis! Turn on the kitchen lights" woke it, and the words after it were sent at the pause (S21);
    - the reply was spoken sentence by sentence;
    - talking over it stopped the speech after the 400 ms guard, kept only what was said, and sent the new words at the pause (S20);
    - hands-free then went back to waiting (S19, S21).
  - On production, the wake word, speech-to-text and speech were each checked live (above).
- [x] **Personas switchable.** In the audit, an assistant made active from the main screen ran the turn with its own instructions, model and temperature. A conversation kept its assistant after switching (S22). On production, the active assistant's voice spoke.
- [ ] **A real voice in a real room.** Automation can't cover it. This is the owner's manual check:
  - turn on hands-free with the wake word;
  - say "Hey Jarvis", ask something, and talk over the answer (with headphones);
  - leave it waiting for a while to see false wakes.

### Retrospective
- **What went well:**
  - The Wave 2 action held. Every timing-heavy slice started from a pure reducer or pipeline with exhaustive tests:
    - the voice session (S18);
    - hands-free (S19);
    - barge-in (S20);
    - the wake word pipeline (S21).
  - The real-Chrome step then found only wiring problems, never logic ones.
  - Running the real wake word models in Node before any browser work found the input scaling on day one.
  - Measuring CPU in the audit made RISK-17 a number (4% of one core), not a guess.
- **What hurt:**
  - CI failed on S19 while the merge command still moved the ticket to Done (BUG-020). Merges are gated on a successful check run now.
  - jsdom missed things only real Chrome shows: the nested form (BUG-026) and the duplicated 14.8 MB WebAssembly (BUG-022, found in the build output).
  - drizzle-kit dropped `ON DELETE SET NULL` from an added foreign key a second time.
- **Change for Wave 4:** tools and memory let a model act and remember, so the risks shift from timing to trust:
  - each tool gets a contract test for its input schema;
  - each tool gets an ownership test, and an SSRF test where it fetches;
  - memory gets an IDOR test before any UI;
  - every generated migration is diffed against the schema's foreign key actions before commit.

### Decisions waiting on the owner
- Close sign-up (`SIGNUP_OPEN=false`) once the owner has created an account (RISK-20). Production currently has no users.
- Whether to make the `Jarvis delivery` board public.
- Nobody holds a copy of the production `VAULT_KEY` (see Known Gaps).
- The wake word models are for non-commercial use (CC BY-NC-SA 4.0), which fits a personal project (see Known Gaps).

### Next Up
- **Wave 4 — Capable Assistant**, starting with **S23: Tool-Calling Framework & Built-in Tools (#34)**.

## Entry #036 — S23: Tool-Calling Framework & Built-in Tools (#34)
**Date:** 2026-12-16 | **Slice(s):** `S23` | **Wave:** Wave 4 | **Status:** Completed

### What Was Built
- **A `Tool` port and registry** (`src/shared/ports/tools.ts`, `src/shared/tools/`).
  - A tool is a name, a description, a Zod schema for its arguments and `execute(args, ctx)`.
  - The registry turns the schema into JSON Schema for the provider.
  - Every call is parsed and validated before it runs; a failure goes back to the model as an error message.
- **Four built-in tools:**
  - **date and time**, in the user's own time zone (the page sends it; an unknown zone falls back to UTC);
  - **a calculator**: a small recursive-descent parser, never `eval`;
  - **unit conversion**: length, mass, volume, temperature and speed;
  - **timers**, which run on the device (below).
- **One tool loop for every provider** (`runToolLoop`), used by `/api/chat` and by browser-direct turns. Each round:
  1. text streams through as it arrives;
  2. when the model asks for tools, each call is run and a `tool` event reports it;
  3. the results go back to the model for another round.

  Limits and fallbacks:
  - at most 4 rounds and 8 calls a round, and the last round offers no tools, so the model has to answer;
  - usage is summed and reported once;
  - a model that rejects the `tools` field (a 400 before any output) is asked again without them, and a model known not to take tools isn't offered any;
  - when tools are offered, the system prompt asks for a short answer after a tool runs, which keeps spoken replies brief.
- **Adapters** send `tools`, then replay calls and results in their own format: OpenAI `tool_calls` and `tool` messages, Anthropic `tool_use` and `tool_result` blocks. The shared chat contract checks both, for every chat provider.
- **Per-assistant allow-list.** Settings → Assistants has a Tools checklist; ticking every tool saves "all", so tools added later are included. Migration `0013` adds `assistants.tools`. Only allowed tools are offered, and a call to any other is refused.
- **In the transcript:**
  - the tools a reply used show as short lines above it ("Calculator: 6*7 = 42"). They are saved with the reply (the server's, and browser-direct ones within bounds), shown again after a reload, and never read aloud.
- **Timers on this device.** A timer call is checked on the server, then the page runs it:
  - a countdown with Cancel shows above the conversation;
  - when it ends, it chimes, shows a notice and is announced to screen readers;
  - the page checks the call again before running it, and a saved reply's timer never runs again.

### Key Decisions & Trade-offs
- **The loop lives in shared code.** The Worker and the page run the same loop, the same tools and the same checks, so a browser-direct Ollama model gets tools too.
- **Client tools are "check, acknowledge, carry out".** The loop validates the call and tells the model the timer is set; the page starts it from the `tool` event. The model never waits on the page.
- **Tools are pure computation for now.** Nothing fetches, so there is no new SSRF or prompt-injection surface yet (RISK-16). Web tools come later with result wrapping.
- **History keeps only text.** Later turns don't replay earlier tool calls (Known Gaps).

### Gotchas / Friction
- The calculator looked names up with `in`, so "constructor" reached `Object.prototype` (BUG-027).
- A new timer's countdown started from a stale clock (BUG-028), which only the real-Chrome screenshot showed.
- Two existing tests compared the whole system prompt, which now carries the tool guidance; they now check it starts with the assistant's instructions.
- One audit run failed the S17 "first sentence goes to Workers AI on its own" check. It passed on the rerun with the expected text; the check now prints the text it got, in case it recurs.

### Verification
- Gate green: 884 tests. New tests:
  - **the tools:** calculator cases and refusals (including prototype names), conversions, time zones, timer limits;
  - **the registry:** specs, allow-list, validated arguments only, errors back to the model;
  - **the loop:** rounds, replayed calls and results, the last round without tools, usage once, retry without tools, errors, abort between calls, the per-round cap;
  - **the shared chat contract** (tool call events, tool replay, no tools when none), for every chat provider;
  - **the route:** the `tool` event, saving and reloading tool runs, a tool-only reply, the time zone, the assistant's allow-list, no tools for a model known not to take them, bounded browser-direct saves;
  - **browser-direct:** tools run in the page, saved with the reply, no tools for a non-tool model, retry without tools;
  - **the page:** tool lines with axe, saved tools not run again, timers counting down, chiming, announcing and cancelling, invalid timer calls ignored, the assistant's Tools checklist.
- Mutation checks: 13 run, and every guard that remains is caught.
  - Caught: the allow-list, validated arguments only, own-property names, the last round without tools, the retry without tools, the per-round cap, no tools for non-tool models (server and page), timer limits, the time zone fallback, saving a tool-only reply, the countdown refresh.
  - The first run left two survivors. One was a redundant check in the chat hook, which was removed (the timers already refuse a failed call). The other was saving a tool-only reply, which got its own test.
- `pnpm app:audit` passed (128 checks) in real Chrome:
  - through the Worker, the calculator ran between rounds and showed above "The answer is 42.";
  - a 3-second timer showed with axe passing, then chimed and said so;
  - after a reload the timer call showed but didn't run again;
  - a browser-direct turn ran the calculator in the page without calling `/api/chat`.

### Next Up
- **S24:** long-term memory.

---

## Entry #037 — S24: Long-Term Memory (#35)
**Date:** 2026-12-16 | **Slice(s):** `S24` | **Wave:** Wave 4 | **Status:** Completed

### What Was Built
- **A `MemoryStore` port** (`src/shared/ports/memory.ts`) with list, search, add and remove. Limits: 500 characters a memory and 500 memories a user.
  - The D1 store is used for Worker turns.
  - An HTTP store (`/api/memories/scope`) is used for browser-direct turns.
  - Both turn paths run the same memory tools.
- **Three memory tools:**
  - `remember` saves a fact, and the save shows in the conversation ("Remember: …");
  - `recall` searches memories;
  - `forget` deletes one by the id shown in the prompt.

  They join the per-assistant Tools checklist, which now has 7 tools.
- **Memories in every turn.** The turn's persona gets the memories in scope: all of them while there are 8 or fewer, otherwise the 8 that share the most words with the user's message. They go under a heading that says they're facts the user told Jarvis, not instructions.
- **Memory scopes.** Each assistant has a Memory setting: *Shared with your other assistants* (the default) or *Its own, kept apart*.
  - Migration `0014` adds `assistants.memory_scope` and the `memories` table.
  - Deleting an assistant deletes its own memories (cascade), and deleting the user deletes them all.
- **Settings → Memory.** A new tab lists every memory with who sees it ("Shared" or "Only Diary") and when it last changed. Each memory can be edited in place or deleted, and Clear all asks first.

### Key Decisions & Trade-offs
- **Only explicit saves** (ADR-0007). Nothing is extracted in the background, so the user can always see what was kept, and text the model reads can't quietly plant a memory (RISK-16).
- **Keyword recall, not vectors** (ADR-0007). At up to 500 short facts, ranking in the Worker is instant and needs no Vectorize index or embedding calls. Vectorize can later sit behind the same `search`.
- **The scope always comes from an assistant the caller owns**, never from the request. The `/scope` routes look the assistant up by user and id, and another user's assistant gets 404 (RISK-14).
- **The chip shows the fact itself.** The tool's summary is the saved text, so the line reads "Remember: The auditor likes jazz" rather than repeating the verb.

### Gotchas / Friction
- The limit test first seeded 500 rows through a user-id lookup that failed a foreign-key check. It now seeds them with one recursive-CTE `INSERT … SELECT`.
- In the first audit run, the follow-up message was typed while the reply after the tool round was still streaming, so it was never sent. The audit now waits for that reply.

### Verification
- Gate green: 903 tests. New tests:
  - **relevance:** keywords, ranking and ties, all-or-ranked per turn, the prompt heading;
  - **the tools:** remember, recall and forget, and the error when there's no memory store;
  - **the routes:** CRUD, scope separation, IDOR (another user's memories and assistants), the 500 limit (409 `memory_full`), the cascade on assistant delete, and 401 for anonymous callers;
  - **chat:** saved only through the tool, injected into later turns, and own-scope isolation;
  - **browser-direct:** the remember tool goes through `/api/memories/scope?assistantId=` for the turn's assistant;
  - **the page:** the Memory tab with axe, scope labels, editing (an empty edit is refused), deleting, and Clear all.
- Mutation checks: 8 run, all caught. They covered:
  - the store's scope filter;
  - the user check on edit and delete;
  - the scope check on a tool's delete;
  - the limit;
  - an assistant's own scope;
  - the ownership check on `/scope`;
  - injecting memories into the prompt;
  - the recall limit.
- `pnpm app:audit` passed (133 checks) in real Chrome:
  - a browser-direct "remember" saved the fact through the tool and showed it in the conversation;
  - the next turn's system prompt carried it under the facts heading;
  - Settings → Memory listed it (axe clean), saved an edit that survived a reload, and cleared everything after asking.

### Next Up
- **S25:** web skills (weather and web fetch), behind the SSRF guard and with fetched content wrapped as untrusted.

---

## Entry #038 — S25: Web Skills (Weather & Web Fetch) (#36)
**Date:** 2026-12-16 | **Slice(s):** `S25` | **Wave:** Wave 4 | **Status:** Completed

### What Was Built
- **A `WebAccess` port** (`src/shared/ports/web.ts`) with three operations: fetch a page, get the weather and, optionally, search.
  - The Worker implements it with three adapters in `src/worker/adapters/web/`, built per request in the container.
  - Browser-direct turns use the same tools over `/api/web/*`, so the page never fetches anything for a tool.
- **Weather** (`get_weather`), from Open-Meteo, which needs no key.
  - A place name is geocoded first. With no place, the tool uses the device's location if the user shares it; otherwise it asks which place.
  - It returns one line a spoken reply can use: "Paris, Île-de-France Region, France: 8°C and overcast (feels like 5°C), wind 13 km/h, today 7 to 11°C, 0% chance of rain".
- **Read a web page** (`fetch_page`). The Worker fetches the page behind the SSRF guard, turns the HTML into plain text and returns it fenced as untrusted.
  - A new `checkFetchUrl` shares the base-URL guard's host rules. It also allows query strings and refuses non-standard ports and credentials.
  - Redirects are followed by hand, and every hop is checked again.
  - Only text pages are read, at most 1 MB within 8 seconds, and at most 20,000 characters of text.
- **Web search** (`web_search`) through Brave's Search API, only when the owner sets `BRAVE_SEARCH_KEY`. Without the key, the tool is left out of every turn, on the server and in the page.
- **Location, with consent.** Settings → Account has "Use this device's location for the weather", off by default and set per device.
  - Ticking it asks the browser's permission straight away; if permission is denied, the setting stays off and the page says why.
  - When on, a turn carries the coordinates rounded to about a kilometre. They are reused for ten minutes and never stored.
- **Failures are answers, not crashes.** Every web failure is a `WebToolError` with a plain message, such as "The page answered 404 Not Found." or "No place called … was found.". It goes back to the model, which can tell the user.

### Key Decisions & Trade-offs
- **The Worker does all fetching.** Even when the model runs in the browser, pages go through `/api/web/fetch`. There is one guard and one set of limits, and no CORS workarounds.
- **The fence can't be closed from inside.** Fetched text goes in `<untrusted_web_content>`, and any copy of that tag in the page is defused. A note after the fence says to treat the text as information, not instructions (RISK-16).
- **Tag-based text extraction, no DOM.** A small extractor drops scripts, styles, navigation, footers and forms, then keeps one line per block. It runs the same in the Worker and in tests. A full Readability port wasn't worth its size for spoken answers.
- **Search is optional and owner-keyed.** A per-user search key would need a new connection type and settings UI; one Worker secret covers a personal assistant.
- **The audit uses the real Open-Meteo.** It needs no key and gives a true end-to-end check. A local stand-in would have added a development-only setting to the Worker.

### Gotchas / Friction
- **BUG-029** (found by the audit). A message sent straight after the page loaded went to the server for a browser-direct connection, because the connections list hadn't loaded yet. Turns now wait for the settings, assistants and connections first.
- In the audit, messages were sometimes typed while a reply was still finishing, when Stop replaces Send and Enter does nothing. From S22 on, the audit waits for Send before typing.
- Open-Meteo names the region "Île-de-France Region", so the weather check matches the shape of the line rather than exact names.

### Verification
- Gate green: 952 tests. New tests:
  - **guard:** `checkFetchUrl`, with 13 refused address forms and a local-development case;
  - **text:** extraction and entity decoding;
  - **fence:** can't be closed from inside;
  - **weather codes;**
  - **tools:** each web tool, including missing location, failures as errors, and search only with a provider;
  - **adapters:** the page fetch (manual redirects, every hop checked, redirect limit, content type, statuses, byte and text caps, timeout, a user's stop); Open-Meteo (geocode then forecast, coordinates, unknown place, outage); Brave (key in a header only, refused key, rate limit);
  - **routes:** `/api/web/*` for signed-in users only, private addresses refused before any fetch, coordinates rounded, search only with a key that never leaves the Worker;
  - **a Worker turn:** reads a page and hands it to the model fenced, uses location only when sent and rounded, and offers browser-direct turns only the tools the server can run;
  - **the page:** web tools through the Worker with the shared location, refusals as errors, the location setting (off by default, permission denied, axe), the turn location (consent, rounding, ten-minute reuse, never failing a turn), and BUG-029.
- Mutation checks: 12 run, all caught. They covered:
  - the host check;
  - standard ports;
  - every redirect hop;
  - manual redirects;
  - the byte cap;
  - the content type;
  - the fence's defusing;
  - leaving out unavailable tools;
  - coordinate rounding (route and chat);
  - location consent;
  - fencing fetched pages.

  BUG-029's test fails on the old code.
- `pnpm app:audit` passed (139 checks) in real Chrome:
  - a browser-direct turn read a local page through the Worker, and the model got it as readable text inside the untrusted fence;
  - "What's the weather in Paris?" came back from the real Open-Meteo through `/api/web/weather`;
  - the location setting is off by default and axe-clean.

### Next Up
- **S26:** usage, cost and latency dashboard.

---

## Entry #039 — S26: Usage, Cost & Latency Dashboard (#37)
**Date:** 2026-12-16 | **Slice(s):** `S26` | **Wave:** Wave 4 | **Status:** Completed

### What Was Built
- **`usage_events`** (migration `0015`): one row for every chat turn, server transcription and server spoken reply. Each row records:
  - tokens in and out, audio seconds and characters;
  - time to first token, whole-reply time and time to first audio;
  - an estimated cost.

  Deleting a conversation keeps its usage; deleting the user deletes it.
- **Recorded where it happens:**
  - Worker chat turns, stopped ones included, because the tokens were still used;
  - browser-direct turns, as the page measured them, when the reply is saved;
  - `/api/stt` and `/api/tts`.

  The page reports the time to first audio for a spoken reply, which is added to that turn's row. Writing usage never fails the turn or the speech it describes.
- **Cost estimates** (`src/shared/usage/prices.ts`). Chat costs come from the provider's own published price (OpenRouter, from the model cache), then a list-price table for OpenAI, Anthropic, Groq and xAI. Speech costs come from per-minute and per-character rates.
  - Local models and browser voices cost nothing.
  - An unknown model is counted as unpriced, never guessed.
  - The estimate is fixed when the event is recorded, so later price changes don't rewrite history.
- **Settings → Usage**, a new tab:
  - a period picker (7, 30 or 90 days, or a year);
  - tiles for turns, tokens, estimated cost, and median and p95 first-token and first-audio times;
  - tables by provider and model (tokens, cost, and p50/p95 first token, whole reply and first audio), by speech engine and by day, with days in the page's time zone;
  - CSV export.

  Every cost is labelled as an estimate, and a partial sum says how many events had no price.

### Key Decisions & Trade-offs
- **Summaries are computed in the Worker from raw events** (`summarizeUsage`, shared and pure). Percentiles and time-zone days are simpler and testable in TypeScript, and a person's usage is small. Reads are capped at the newest 20,000 events, and the page says when the cap was reached.
- **Tables and tiles, no chart.** The numbers people check here are exact amounts per model and day, which a table shows better. Tables are accessible without a separate table view.
- **The CSV defuses spreadsheet formulas.** A model name starting with `=`, `+`, `-` or `@` gets a leading `'`, so opening the export can't run anything.
- **Time to first audio is reported after the reply is saved, with retries.** The turn's row is written as its reply is saved, which can land just after the first sound, so the page tries again twice on a 404.

### Gotchas / Friction
- **BUG-030:** a turn finishing within a millisecond had a 0 ms total, which `|| null` turned into "unknown". A flaky CSV test caught it.
- The first screenshot showed a lone tile stretched across the row, and "$0.00 + 17 unpriced" for a provider with no prices at all. The tiles now sit in a grid, and a row with no prices says "No price known".

### Verification
- Gate green: 971 tests. New tests:
  - **prices:** published price first, the table, local models free, unknown models unpriced; chat and speech costs;
  - **summary:** nearest-rank percentiles, grouping, partial cost sums, days by time zone, CSV quoting and formula defusing;
  - **routes:**
    - each source is recorded (server turn with cost, browser-direct turn, server speech);
    - time to first audio is added once, by its owner only;
    - signed-in users only, scoped to the caller, the period checked;
    - CSV download;
    - usage is kept when a conversation is deleted and removed with the user;
    - a failed usage write never fails the turn;
  - **the page:** tiles, tables, unpriced labels, axe, the period changing the query and export link, the empty state, and first-audio retries.
- Mutation checks: 7 run, all caught. They covered:
  - scoping the summary and the first-audio update by user;
  - first audio added only once;
  - CSV formula defusing;
  - swallowing usage write errors;
  - published prices first;
  - the period check.
- `pnpm app:audit` passed (143 checks) in real Chrome:
  - Settings → Usage listed both models the audit used, with totals, and passed axe;
  - Export CSV downloaded 28 events.

### Next Up
- **S27:** rate limits, provider fallback and resilient errors.

---

## Entry #040 — Wave 4 Close-Out: A Capable Assistant Live, Verified and Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 4 close-out (S23–S26) | **Wave:** Wave 4 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 4.**
  - `pnpm deploy` applied migrations `0013`–`0015` to the remote D1: assistant tools, memories and usage events.
  - It then deployed `main` to <https://jarvis.tomtarpeydev.workers.dev> and the smoke test passed.
- **The live app passed `pnpm app:audit --url`** in real Chrome: 39 checks, with axe on every screen. Tools, memory, web skills and usage need the local fake chat provider, so they ran against local dev in each slice (143 checks for S26).
  - The first live run failed once. A message sent straight after choosing a default model got "Choose a default model" (BUG-031); the rerun passed.
- **Wave 4 checked on production through the API** with two throwaway accounts (31 checks):
  - **tools:** an assistant's tool allow-list saves and resets (`0013`);
  - **memory (`0014`):**
    - an assistant with its own memory sees only its own;
    - Settings lists every memory, and edit and Clear all work;
    - the other user can't read, edit or delete them, or use the assistant's memory (404);
  - **web skills:**
    - `https://example.com/` was read as text in 127 ms;
    - the metadata address, `localhost`, `10.0.0.1` and port 8443 were all refused with the guard's message (422);
    - Open-Meteo gave Paris at 8°C and overcast in 355 ms, and coordinates worked;
    - web search is off and not offered without a key;
  - **usage (`0015`):**
    - a Workers AI spoken reply was counted (12 characters, unpriced);
    - the other user's usage is separate;
    - the CSV downloads;
    - an unknown period is refused;
    - the other user can't set a turn's first-audio time;
  - **anonymous access:** calls to memories, usage, the export and the web fetch get 401.
  - A live redirect-to-metadata check through a public redirector was inconclusive: the redirector refused the Worker with a 403. Redirect hops are covered by mutation-checked tests (S25).
- Every throwaway account was deleted from the production D1. All 13 tables count zero.

### Stage 5 exit gate (Capable Assistant)
- [x] **Jarvis uses tools.**
  - In real Chrome:
    - the calculator ran between rounds through the Worker, and in the page for a browser-direct model;
    - a timer ran on the device;
    - a page was read and handed to the model fenced as untrusted;
    - the weather came from the real Open-Meteo (S23, S25).
  - On production, the web tools answered live.
- [x] **Jarvis remembers facts across conversations.** In real Chrome, "remember" saved through the visible tool, and the next turn's prompt carried the fact (S24). On production, scopes and ownership held.
- [x] **The usage dashboard shows real numbers.** In real Chrome, Settings → Usage counted the audit's own turns by model, with p50/p95 latency, speech and CSV (S26). On production, a real Workers AI spoken reply was counted.

### Retrospective
- **What went well:**
  - The Wave 3 action held. Every tool has a schema contract. Memory had its IDOR and scope tests before its UI, and they caught nothing because the guards were written against them. Every migration's foreign keys were checked, and all three were right first time.
  - 40 mutation checks across the wave (13, 8, 12 and 7). The only survivors were S23's first two, which led to one redundant check being removed and one missing test being added.
  - Shared code paid off again: one tool loop, one memory port and one web port serve both Worker and browser-direct turns. Each browser-direct path got its server-side proxy with the same guard, rather than a weaker copy.
- **What hurt:**
  - Timing bugs moved from the voice pipeline to the page's data. BUG-029 (a turn routed before connections loaded) and BUG-031 (a turn racing an optimistic save) are the same family: the page acting on data it hasn't confirmed.
  - Real Chrome found both. Unit tests with settled queries could not.
  - The audit's own typing raced streaming replies, and it now waits for Send.
- **Change for Wave 5:**
  - Hardening starts by fixing BUG-031. Every turn-starting path gets a "sent before data settles" test.
  - Rate limits and fallback get the pure-function-first treatment that worked for voice timing: decide in a tested function, and keep routes thin.

### Decisions waiting on the owner
- Close sign-up (`SIGNUP_OPEN=false`) once the owner has created an account (RISK-20). Production has no users.
- Whether to make the `Jarvis delivery` board public.
- Nobody holds a copy of the production `VAULT_KEY` (see Known Gaps).
- Optional: `wrangler secret put BRAVE_SEARCH_KEY` to turn on web search.
- A real voice in a real room stays the owner's manual check (Stage 4).

### Next Up
- **Wave 5 — Hardening & Release**, starting with **S27: Rate Limits, Provider Fallback & Resilient Errors (#38)**.

---

## Entry #041 — S27: Rate Limits, Provider Fallback & Resilient Errors (#38)
**Date:** 2026-12-16 | **Slice(s):** `S27` | **Wave:** Wave 5 | **Status:** Completed

### What Was Built
- **Per-user rate limits** (migration `0016`, `rate_limits`). Each user gets fixed one-minute windows per bucket:
  - chat: 30 (Worker and browser-direct turns count together);
  - speech-to-text: 30;
  - text-to-speech: 240 (one call per spoken sentence);
  - web tools: 60.

  Over the limit, the route answers `429` with `Retry-After` and a message saying how many seconds to wait, which the page shows as it is. One upsert counts each request and returns the new count; a user's older windows are pruned when a new one starts.
- **Fallback models per assistant.** Settings → Assistants has up to two "Fallback models", each one of your own server chat connections plus a model id.
  - If the assistant's model is rate limited, failing upstream or unreachable before it writes anything, the next one takes the turn.
  - The stream sends a `fallback` event, and the reply reads "Fallback: llama-x on Fast was rate limited, so gpt-x answered."
  - The saved reply and its usage record name the model that actually answered.
  - A fallback whose connection was deleted is skipped. A refused key or a bad request never falls back, because another model wouldn't fix it.
- **Retries for speech.** Transcription and spoken replies are retried twice, with full-jitter exponential backoff (at most 250 ms, then 500 ms). They retry only on rate limits, upstream errors and network failures, and stop at once if the request is aborted (`withRetry`, `src/shared/net/retry.ts`).
- **Spoken errors.** When a reply that would have been read aloud fails, Jarvis says so in one short, fixed sentence (`spokenError`), such as "The model is busy right now. Try again in a moment." It never reads out the provider's message. The full message stays on screen.
- **Vault key rotation:** `pnpm vault:rotate` ([RISK-03](BUGS_AND_MITIGATIONS.md#risk-03), DEPLOYMENT.md).
  - The vault loads `VAULT_KEY_NEXT` as the next version, which seals while both keys open.
  - A token-guarded `/api/admin/vault` (a 404 without its one-off token, compared in constant time) reports counts per key version, and re-seals connection keys and headers in batches.
  - The script adds the token and the next key, re-seals until none remain, swaps keys in a single `wrangler secret bulk` call, then removes the token.
  - Keys travel on stdin and are never printed. `--save-key` writes a copy for the owner.
- **BUG-031 fixed.** A turn waits (up to 5 s) for any settings save still in flight, so choosing a default model and sending straight away uses the model just chosen.

### Key Decisions & Trade-offs
- **Fixed windows in D1, not a Durable Object.** The limits are there to stop a leaked session or a runaway page, not to meter precisely. A D1 upsert is one round trip and needs no new binding. A burst across a window edge can briefly double the limit (KNOWN_GAPS).
- **Fallback only before the first output.** Switching models mid-sentence would splice two voices into one reply. Once a model has started, a failure ends the turn with an error, as before. The chain commits to the first model that produces anything.
- **Retries for speech, fallbacks for chat.** Speech calls are idempotent and short, so retrying is safe. A chat turn has a cost and a stream, so it isn't repeated; another model answers instead.
- **The rotation route is public but closed by default.** It sits outside the session guard, because no user should be able to re-seal everyone's secrets, and answers 404 unless a long token is set. The token lives only for the length of a run.
- **Errors are spoken only when the reply would have been.** The spoken-replies setting decides, so a typed question with "after I speak" stays quiet.

### Gotchas / Friction
- **Rolling back after a rotation would break every key.** A Worker version carries its secrets, so `wrangler rollback` past a rotation restores the old `VAULT_KEY`. DEPLOYMENT.md now says to roll forward instead.
- **Two mutants survived at first:**
  - The retry test didn't check that an already-aborted request skips the wait. The test now checks it.
  - The spoken-error check tested "started by voice" on top of "would be spoken". That was redundant, so the code was simplified to the setting alone.

  A third check showed the assistant route test didn't cover a browser-direct fallback; that case was added.
- Playwright's `isVisible()` doesn't wait, so the audit's fallback check read the page before the note arrived. It now waits for the text.

### Verification
- Gate green: 1023 tests. New tests:
  - **routes:**
    - fallback on a 429, with the event, the saved model and usage;
    - no fallback on a refused key;
    - another user's, missing or browser-direct fallback connections refused on save;
    - a deleted fallback skipped;
    - 429 with `Retry-After` for chat, browser-direct turns, speech and web, isolated per user and counted correctly;
    - text-to-speech retried after a 503 but not after a 401;
  - **rotation:**
    - 404 without the token, 401 with a wrong one or with only a session;
    - a full rotation that keeps keys and headers opening, mid-rotation and after the swap;
    - unreadable secrets left alone;
    - inconsistent versions refused;
    - the script's steps against a fake Worker, including a half-done rotation and secrets that won't re-seal, with nothing secret logged;
  - **unit:** `withRetry`, backoff, the rate decision, `fallbackChatModel`, `spokenError` and the vault's next key;
  - **the page:**
    - the fallback form (server connections only, a model required, empty rows dropped);
    - the fallback note;
    - the rate-limit message;
    - spoken errors (said for a spoken turn, quiet for a typed one or with spoken replies off).
- Mutation checks: 16 run, all caught. They covered:
  - the limit comparison, `Retry-After`, the count increment and the web limiter;
  - retry on abort and which speech errors retry;
  - the fallback error kinds and the server-only fallback check;
  - the token comparison and minimum length;
  - header re-sealing, sealing with the next key and the script's swap;
  - the spoken-error condition.
- `pnpm app:audit` passed (145 checks) in real Chrome. The fake provider answers 429 for "overload". The audit's assistant has a fallback, and the reply read "Fallback: fake-model on Fake local was rate limited, so fake-model-large answered." The fake provider confirmed the fallback model ran.

### Next Up
- **S28: PWA, Shortcuts & Accessibility Pass (#39).**

---

## Entry #042 — S28: PWA, Shortcuts & Accessibility Audit (#39)
**Date:** 2026-12-16 | **Slice(s):** `S28` | **Wave:** Wave 5 | **Status:** Completed

### What Was Built
- **Installable app.**
  - A web app manifest: standalone, with 192 and 512 px icons, a maskable icon and shortcuts for a new conversation and Settings.
  - An Apple touch icon, and theme colours for light and dark.
  - The icons are rendered from the favicon's mark in headless Chrome by `scripts/pwa/icons.mjs`.
- **A shell-caching service worker** (`public/sw.js`), registered only in production builds:
  - pages are network-first, with the cached shell when offline;
  - hashed `/assets/*` are cache-first, keeping at most 60;
  - icons and the manifest refresh in the background.

  It never handles the API, audio, non-GET requests or other origins, so nothing personal or spoken is stored on the device ([RISK-21](BUGS_AND_MITIGATIONS.md#risk-21)). `/sw.js` is served `no-cache`, and a new worker takes over at once and drops older caches.
- **Command palette** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>, or the Commands button). It's a dialog with an ARIA combobox and listbox: arrow keys, Home and End move, Enter runs, and a status line counts the matches. Its commands:
  - a new conversation, and going to the message box;
  - switching to each other assistant;
  - every settings tab;
  - the three themes;
  - the shortcuts help.
- **Shortcuts.** One table drives both the handlers and the <kbd>?</kbd> help dialog:
  - <kbd>Alt</kbd>/<kbd>Option</kbd> + <kbd>N</kbd>: new conversation;
  - <kbd>Alt</kbd>/<kbd>Option</kbd> + <kbd>A</kbd>: the palette narrowed to "switch to";
  - <kbd>/</kbd>: the message box;
  - <kbd>?</kbd>: help;
  - plus the existing hold <kbd>Space</kbd> to talk and <kbd>Escape</kbd> to stop.

  Letters match by key code, so Option on a Mac works. Single keys never fire while typing, and keys inside an open dialog belong to it. The README lists them.
- **The signed-in app loads after sign-in** (`React.lazy`). The sign-in page no longer downloads the whole app: its entry script is 128 KB gzipped, and the shell (69 KB gzipped) loads after sign-in.
- **`robots.txt`**, keeping crawlers off `/api/`.
- **Non-voice equivalents.** Every voice action already had one: typing for talking, the Stop button and <kbd>Escape</kbd>, Read aloud and Stop reading, and the hands-free and wake-word toggles in Settings. Captions of both sides show whenever voice is active, with no setting to turn them off, so they are on by default.

### Lighthouse (production preview, mobile emulation, signed-out page)
| Category | Score |
| :--- | :--- |
| Accessibility | **100** |
| Best Practices | 96 (the expected 401 from the signed-out session check) |
| SEO | 100 (92 before `robots.txt`) |
| Performance | 84 (73 before the lazy shell). First contentful paint 3.0 s, largest contentful paint 3.6 s, no blocking time, no layout shift |
| PWA | Lighthouse 12 dropped the PWA category. Chrome's own check (`Page.getInstallabilityErrors`) reports **no installability errors** and no manifest errors |

The service worker controlled the page after one load. Cache Storage held the shell, CSS, JS, favicon, manifest and an icon, and no `/api/` entry. Offline, a deep link (`/settings/voice`) still opened the app shell.

### Key Decisions & Trade-offs
- **A hand-written service worker, not a plugin.** The policy is about 100 lines and is tested directly in a Node VM with fake caches. A generated worker would precache by manifest, but the exclusions here are the point.
- **Network-first pages.** A deploy is picked up on the next load. Hashed assets can be cache-first because their names change with their contents.
- **No offline features.** Conversations and keys stay on the server. Offline, the app opens, and that's all ([KNOWN_GAPS](KNOWN_GAPS.md)).
- **The Commands button hides on phone widths.** The header has no room at 360 px, and touch users already have every command on screen.

### Gotchas / Friction
- Cloudflare's asset server redirects `/index.html` to `/`, and a redirected response can't answer a navigation. The shell is cached under `/`, and only unredirected `200` HTML is stored.
- `import.meta.env` wasn't typed in this setup. The check reads it through a narrow cast; the built bundle shows the production flag replaced (`t=!0`).
- **Four mutants survived the first run:**
  - The service worker tests asked about paths that fell through to "not handled" anyway. They now use the real cases: a hashed `/assets/*.mp3`, audio destinations and a POST to an asset.
  - The `/vad/` and `/wake/` exclusion was redundant, so it was removed.
  - The guard that leaves keys inside an open dialog to that dialog got its own test.

### Verification
- Gate green: 1040 tests. New tests:
  - **shortcuts:** key mapping, typing left alone, platform labels, command building and filtering;
  - **palette:** Ctrl+K, filtering, `aria-activedescendant`, Enter runs a command, wrap-around arrows, no matches, Alt+A narrowing and switching, keys inside a dialog, Alt+N, `/`, `?`, axe;
  - **service worker:** never the API, audio, models or POST; offline shell; failed pages not cached; cache-first assets; pruning; old caches removed; production-only registration.
- Mutation checks: 10 run, all caught. They covered:
  - the API, audio and method exclusions, and caching only OK responses;
  - pruning and removing only older Jarvis caches;
  - typing, repeat and dialog guards;
  - production-only registration.
- `pnpm app:audit` passed (155 checks) in real Chrome at 1280 px light and 360 px dark:
  - Ctrl+K opened the palette, typing "usage" plus Enter opened Settings → Usage, and the palette passed axe;
  - `?` listed the shortcuts and passed axe;
  - the manifest named the app, with 192 and 512 px icons that load.
- A real microphone and speakers remain the owner's manual check.

### Next Up
- **S29: Documentation, Screenshots & v0.1.0 Release (#40).**

---

## Entry #043 — S29: Screenshot Docs, Changelog & v0.1.0 Release (#40)
**Date:** 2026-12-16 | **Slice(s):** `S29` | **Wave:** Wave 5 | **Status:** Completed

### What Was Built
- **Repeatable screenshots:** `pnpm docs:screenshots`.
  - It runs the real-browser app audit (local Worker, a fake provider, a throwaway account) with screenshots on.
  - It keeps 13 curated screens in `docs/screenshots/` and writes `docs/screenshots/index.json`, with each screen's title, caption, theme and width, for the site's gallery (S35).
  - It rewrites the README's tour section between markers.

  Nothing is hand-cropped, so the tour is always the current app.
- **README tour.** Thirteen screens with captions, from chat and spoken replies to hands-free, the wake word, tools and fallbacks, memory, web skills, providers, voice settings, assistants, usage, the command palette, and the phone-width dark theme. The README status, its keyboard shortcuts and its document table are brought up to date.
- **`CHANGELOG.md`, generated:** `pnpm changelog [-- --version X.Y.Z]`.
  - It reads the conventional commits on `main` (first parent) and groups each release by type, linking each PR.
  - Each tag is a release. Commits after the last tag are "Unreleased", or the version being prepared.
  - Release commits are left out. The early `S19: …` subject counts as a feature.
- **`docs/RELEASE_CHECKLIST.md`:** before, prepare (release PR), ship (deploy, live audit, tag, GitHub Release, site) and after.
- **v0.1.0:** `package.json` moves to `0.1.0`. This PR is the release PR (`chore(release)`). After it merges, production is deployed with migration `0016`, smoke-tested and audited live, then tagged `v0.1.0` with a GitHub Release. The results are recorded in the Wave 5 close-out.

### Key Decisions & Trade-offs
- **Screenshots come from the audit, not a second script.** One walk through the app both checks it and photographs it, so a screenshot can't show a screen the checks didn't pass. The cost: a tour stop is limited to screens the audit visits.
- **The changelog is generated, and commit messages are the source.** Squash-merged PR titles are already full sentences, so the changelog reads as a list of what shipped. The test checks the parser and layout, not the committed file, which would change with every merge.
- **PNG screenshots, committed (868 KB).** The README and the site need them offline and deterministic. Re-running the command replaces them in place.

### Gotchas / Friction
- An old audit step sent the message "Hello Claude" while testing the Anthropic adapter's error mapping, which would have put that title in public screenshots. It now sends "Hello there".
- An `S19: …` subject also matches the conventional `type:` pattern, so slice prefixes are checked first.

### Verification
- Gate green. New tests:
  - **the tour:** index entries, markers and alt text, section replacement, and the committed index and README matching the tour definition;
  - **the changelog:** subject parsing (scopes, breaking changes, issue and PR numbers, slice prefixes), grouping and order, release and non-conventional commits left out, newest release first.
- `pnpm docs:screenshots` ran the full audit (passed) and kept all 13 screens.
- No security-relevant code changed in this slice, so no mutation checks were needed. The audit's own checks ran unchanged.

### Next Up
- Merge, deploy, tag `v0.1.0`, publish the Release.
- Then **S35: Gallery, Voice Demos, Latency & Release Pages (#49)** and the Wave 5 close-out.

---

## Entry #044 — S35: Gallery, Voice Demos, Latency & Release Pages (#49)
**Date:** 2026-12-16 | **Slice(s):** `S35` | **Wave:** Wave 5 | **Status:** Completed

### What Was Built
- **Gallery and tour** on the site, from `docs/screenshots/index.json`:
  - `/gallery/` is a grid of the 13 screens, each linking to its stop on `/tour/`;
  - the tour shows every screen at full size with its caption, numbered;
  - the gallery is in the header navigation.
- **Voice demos** (`/demos/`): two clips, "Wake word to answer" (8 s) and "Barge-in: talking over Jarvis" (13 s), each with a full transcript tied to its video.
  - The audit's new `--demos` mode records them during its real wake-word and barge-in steps. Chrome's screencast supplies the frames, which are drawn on a canvas and encoded to WebM by the browser's own `MediaRecorder`, so no video tools are needed.
  - The page says plainly how they were made: a synthetic voice into a fake microphone, real on-device detectors, scripted recognition, a stand-in model and no sound.
- **Latency** (`/latency/`): horizontal bar charts of median time to first token and time to first audio per provider and model, from a committed snapshot (`site/data/latency.json`).
  - Hovering or focusing a bar shows its p95 and sample count, and a table under each chart has every value.
  - `pnpm docs:screenshots` writes the snapshot from the audit's usage CSV. `pnpm site:latency -- <export.csv>` replaces it with a real export from Settings → Usage, keeping only chat-turn times.
  - The current snapshot is stand-in data, and the page says so.
- **Releases and changelog** (`/releases/`, `/changelog/`), generated from `CHANGELOG.md`. Each release card shows its date and counts per group, and links to the GitHub Release and its changelog heading. Releases are in the header navigation.
- **`pnpm docs:screenshots` now refreshes all of it in one audit run:** screenshots, the README tour, demo clips with transcripts, and the latency snapshot.

### Key Decisions & Trade-offs
- **The clips come from the audit, like the screenshots.** The clips show flows the audit has just checked. Real audio needs a person at a microphone; that stays the owner's job (KNOWN_GAPS).
- **Encoding in the browser.** There's no ffmpeg on the machine, and Playwright's video needs its own download, so frames are replayed onto a canvas at their real times, with pauses over 1.5 s shortened, and recorded with `MediaRecorder` (VP9, about 1 Mbit/s). The two clips are 2.1 MB in all.
- **Charts per the data-viz rules.** One series per chart, so there's no legend:
  - thin bars, square at the baseline with a 4 px rounded end;
  - hairline gridlines and clean ticks;
  - one number at each bar's tip, with p95 in the tooltip and the table;
  - colours from the site's tokens, so each theme gets its own.

  Two charts rather than one with two axes.
- **The chart is capped at its natural width** in CSS, not an inline style, because the site's CSP has no `unsafe-inline` for styles. Otherwise its 13 px labels would scale up to about 20 px on wide screens.

### Gotchas / Friction
- **BUG-032:** at phone width, the devlog grid let its article column grow to its widest unbreakable content, and the new latency table had no scroll wrapper. The site audit's overflow check caught both.
- The first latency note claimed the first-audio times were real Workers AI speech. In fact the audit's spoken replies use its recording stand-in for the browser's voice. The note was corrected before commit.

### Verification
- Gate green. New site tests:
  - CSV parsing (quotes, CRLF);
  - grouping and percentiles, with unknown times skipped rather than counted as zero;
  - clean ticks;
  - the chart (a bar per pair, the p50 at the tip, the p95 tooltip, the table, no legend, the no-samples message);
  - gallery links and alt text;
  - demo video attributes and transcripts;
  - release parsing;
  - the built site (every page present, every screenshot and clip copied, no index or CSV files published, release cards linking to real changelog anchors).

  Axe runs over every built page in jsdom.
- `pnpm site:audit` passed (961 checks): axe with colour contrast, both themes, 1280 and 360 px, the production CSP, no overflow.
- `pnpm docs:screenshots` ran the full app audit (passed). It recorded the barge-in clip (572 frames) and the wake-word clip (358 frames). A frame taken from the barge-in clip at 6 s showed Jarvis mid-speech with the microphone armed and captions on.

### Next Up
- **Wave 5 close-out:** deploy, live audit, cleanup, the Stage 6 gate and the final retrospective, snapshot and site publish. Then link the site's release pages from the GitHub Release.

---

## Entry #045 — Wave 5 Close-Out: v0.1.0 Released, the Plan Complete and the Final Retrospective
**Date:** 2026-12-16 | **Slice(s):** Wave 5 close-out (S27–S29, S35) | **Wave:** Wave 5 | **Status:** Completed

### What Was Built
- **Production runs v0.1.0.** `pnpm deploy` found no pending migrations (`0016` went out with the release), deployed `main` to <https://jarvis.tomtarpeydev.workers.dev>, and the smoke test passed. S35 changed only the site and scripts, so the app is the one tagged `v0.1.0`.
- **The live app passed `pnpm app:audit --url`** in real Chrome again: 49 checks, with axe on every screen.
- **Wave 5 was checked on production at release time** (Entry #043):
  - rate limits: a parallel burst of 36 chat turns gave exactly 30 accepted and 6 refused with 429 and `Retry-After`, and browser-direct turns counted against the same window;
  - fallback models: an invalid fallback is refused (400);
  - the admin vault routes are 404 without `VAULT_ROTATE_TOKEN`;
  - the service worker controls the page and caches no `/api` responses, and Chrome reports no installability errors.
- **The GitHub Release** for `v0.1.0` now links the site's release and changelog pages.
- Every throwaway account was deleted from the production D1, and the count of `@example.invalid` users is zero.

### Stage 6 exit gate (Release v0.1.0)
- [x] **Hardening done.** Per-user rate limits, fallback models, speech retries with backoff, spoken error messages and key rotation (`pnpm vault:rotate`) are live (S27).
- [x] **PWA installable.** Manifest, icons and an app-shell-only service worker; Lighthouse reports no installability errors (S28).
- [x] **Accessibility audit clean.** Lighthouse accessibility 100. The app audit runs axe on every screen, and the site audit runs axe with colour contrast in both themes at 1280 and 360 px.
- [x] **Docs and screenshots.** `pnpm docs:screenshots` refreshes 13 screenshots, the README tour, the demo clips and the latency snapshot in one audit run. There's a release checklist and a generated changelog (S29).
- [x] **Voice demos and latency pages on the site.** Gallery, tour, demos, latency, releases and changelog pages (S35).
- [x] **`v0.1.0` tagged with a GitHub Release** (S29).

### Final retrospective (Waves 0–5)
- **What went well:**
  - **The slice loop held for 35 slices.** Every slice was one ticket, one branch, test-first and gated, with one squash-merged PR. Every wave was deployed and checked live before the next began.
  - **Ports and registries paid for themselves.** Seven chat providers, three speech-to-text engines and four voice engines share one contract suite per port. Adding a provider was an adapter plus a registry entry, never a change to a service.
  - **Real Chrome as a test layer.** `pnpm app:audit` grew from a sign-in check to 155 checks across voice, tools, memory, usage and resilience. It found every timing bug that unit tests couldn't (BUG-029, BUG-031), and the same run now produces the screenshots and demos.
  - **Mutation checks** on every slice kept the tests honest. Most survivors showed a redundant check to remove rather than a missing test.
  - **Living documents.** The devlog, the bugs and mitigations register (32 bugs, all resolved) and the risk register were updated in every slice. A gate test checks that every cited BUG and RISK id exists.
- **What hurt:**
  - Timing was the hardest class of bug throughout: the voice pipeline (barge-in and wake-word handover) first, then the page's data (turns racing loads and saves).
  - Windows line endings from scripted edits broke the linter more than once.
  - Some checks can't be automated: a real voice in a real room, and real latency numbers. The site says where it shows stand-in data.
- **Carry forward:**
  - Decide in pure, tested functions and keep routes and components thin.
  - Give every user-triggered path a "before data settles" test.
  - Replace the stand-in latency snapshot with a real usage export (`pnpm site:latency`).

### Decisions waiting on the owner
- Close sign-up (`SIGNUP_OPEN=false`) once the owner has created an account (RISK-20).
- Whether to make the `Jarvis delivery` board public.
- Nobody holds a copy of the production `VAULT_KEY`. `pnpm vault:rotate -- --save-key <path>` seals every key under a fresh one and saves it.
- Optional: `wrangler secret put BRAVE_SEARCH_KEY` to turn on web search.
- The wake-word models are CC BY-NC-SA, so they're for non-commercial use only.
- A real microphone and speaker check stays manual.

### Next Up
- The delivery plan is complete. New work starts as new slices in `scripts/github/roadmap_data.py`.

---

## Entry #046 — S36: Markdown Rendering Polish & Streaming-Safe Blocks (#99)
**Date:** 2026-12-17 | **Slice(s):** `S36` | **Wave:** Wave 6 | **Status:** Completed

### What Was Built
- **Replies are drawn block by block** (`MarkdownView`). The Markdown is split into its top-level blocks, and each block's sanitised HTML is cached by its source. While a reply streams, only the last block or two re-render; the others keep their DOM nodes.
- **Code blocks are components.** Each has a header with the language's name (`ts` shows as TypeScript, `ps1` as PowerShell) and a Copy button. The button copies just that block's code and announces "Copied". The header is marked `data-no-speak`, so the spoken-sentence highlight never lands on it. This is the hook S37's highlighting and S38's diagrams build on.
- **Fuller Markdown:**
  - headings with a proper scale;
  - nested lists;
  - read-only task lists, labelled "Done" or "Not done";
  - rules and strikethrough;
  - tables with a header row, inside a focusable, labelled region that scrolls sideways;
  - footnotes, numbered in the order they're defined and listed at the end of the reply.
- **Streaming-safe:**
  - an unclosed code fence shows as a code block straight away;
  - a table's lone header row is held back until the next line arrives, so it doesn't flash up as a paragraph first;
  - a finished reply renders exactly like a fresh render of the same text (tested).
- **The audit's fake provider has a "showcase" reply.** It streams rich Markdown in 9-character pieces, the way real models send it. S37–S39 add their blocks to it.

### Key Decisions & Trade-offs
- **Footnotes are plain numbers, not links.** Anchors would need ids unique across every reply on the page. The numbered list is right under the reply.
- **The cache forgets old versions.** Every streamed update changes the last block, so the cache keeps only the blocks still in the reply. Without pruning, a long reply would keep every partial copy of its last paragraph.
- **One sanitiser.** The new renderer hooks (task list boxes, footnotes, table wrapper) go through the same Marked instance. Raw HTML is still escaped, and only http(s) and mailto links survive, footnote text included.

### Gotchas / Friction
- **BUG-033:** axe failed the first rich reply. A wide code block couldn't be scrolled from the keyboard (a latent issue: no earlier audit reply had code wider than the screen), task list boxes had no label, and the Copy button's `aria-label` hid its visible text.
- **BUG-034:** looking at the audit's screenshot showed that lists in replies had no bullets or numbers. Tailwind's base styles remove them, and the reply styles never put them back. This dates from S11 and is likely part of why replies looked unformatted. The audit now checks the computed list markers.
- **The Workers AI daily allowance ran out mid-slice (RISK-22).** After several audit runs, Workers AI answered 429: "you have used up your daily free allocation of 10,000 neurons". It resets at 00:00 UTC, and production's Workers AI voices are down until then too. `pnpm app:audit -- --no-workers-ai` now skips only the S14–S21 voice round trips and says so in its summary.
- Table cells broke words mid-word at phone width ("Lang uage"), inheriting the message's break-anywhere wrapping. Cells now wrap between words, and the table scrolls.
- The accessible name of `Copy<span> Python code</span>` came out as "CopyPython code", because name computation trims the hidden span's leading space. The space now sits in the visible text.

### Verification
- Gate green. New tests cover:
  - headings, lists, task lists, quotes, rules and strikethrough;
  - the table region;
  - footnote numbering, undefined references, and footnotes that try to inject HTML or `javascript:` links;
  - code blocks' language, text and closed state;
  - streamed output against a fresh render;
  - incremental rendering and cache pruning;
  - the table hold-back;
  - language labels;
  - the Copy button and its announcement;
  - unchanged blocks keeping their DOM nodes;
  - the highlight skipping code headers.
- 8 mutation checks, all caught: the HTML escape, undefined footnotes, cache use, cache pruning, the fence-closed flag, the hold-back, the table wrapper and the no-speak filter.
- `pnpm app:audit` passed in full (164 checks) before the allowance ran out. After the last CSS change it passed again with `--no-workers-ai` (132 checks, the S14–S21 section reported as skipped).
  - **Light pass (1280 px):** the showcase reply streamed in. The audit checked code languages, Copy (read back from the real clipboard), the table region, task lists, footnotes, strikethrough and list markers, that nothing was wider than the page, and axe on the reply.
  - **Dark pass (360 px):** the same reply, checked for fit and with axe. The screenshots were looked at in both themes.

### Next Up
- **S37:** syntax highlighting for code blocks.

---

## Entry #047 — S37: Syntax Highlighting for Code Blocks (#100)
**Date:** 2026-12-17 | **Slice(s):** `S37` | **Wave:** Wave 6 | **Status:** Completed

### What Was Built
- **Code blocks are highlighted** in 29 languages:
  - TypeScript, TSX, JavaScript, JSX, Python, Go, Rust, Java, C, C++, C#, Ruby, PHP, Swift, Kotlin;
  - SQL, Bash, PowerShell;
  - JSON, YAML, TOML, HTML, XML, CSS, SCSS, Markdown;
  - Dockerfile, diff and GraphQL.

  Aliases such as `ts`, `py`, `sh`, `ps1`, `yml` and `c++` map to them.
- **Shiki's core, loaded on demand** (ADR-0008). It uses the JavaScript regex engine, so there's no WebAssembly, and each grammar is its own chunk, fetched the first time a reply uses that language. The highlighter module itself is imported only when a finished block needs colouring.
- **Colours are design tokens.** Shiki's css-variables theme maps to ten `--jv-code-*` tokens per theme, and the token test checks each one meets WCAG AA on the code background in light and dark.
- **A block streams in plain and is coloured once its fence closes.** Highlighter output is tokens drawn as React text, never HTML, so the sanitiser's guarantees still hold. If highlighting fails, or the language is unknown, the block stays plain.
- **Long blocks** (over 10 lines) get line numbers from a CSS counter, so the numbers are never selected, copied or spoken, plus a Wrap toggle. Diffs colour added and removed lines.
- **A bundle budget in the gate** (`scripts/eval/bundle-budget.mjs`):
  - the entry the sign-in page loads must stay under 136 kB gzipped (it's 134.1 kB);
  - the signed-in shell chunk must stay under 76 kB (it's 70.4 kB).

  Highlighting added 0.5 kB to the entry and 0.4 kB to the shell.

### Key Decisions & Trade-offs
- **Shiki over highlight.js or Prism** for VS Code-accurate grammars. Shiki's weight only matters if it loads up front, and it doesn't.
- **The budget covers the shell chunk too.** It's lazy-loaded, but every signed-in visit loads it straight after the entry, so it counts as first-load weight.

### Gotchas / Friction
- Grammars are big: C++ is 534 kB before compression. Loading them per language was the only sensible option.
- Mutation checks found two weak tests:
  - the "plain while streaming" test waited 50 ms, less than Shiki's first load, so it couldn't tell "not highlighted" from "not loaded yet" (it now warms the highlighter first);
  - the short-block test used 2 lines, so it didn't pin the 10-line boundary (it now uses exactly 10).
- One survivor stays on purpose: the "no grammar" guard skips loading Shiki for plain text and Mermaid. Without it, the same call fails inside the `try` and still returns plain, so the guard only saves the load.

### Verification
- Gate green, now with the bundle budget step. New tests cover:
  - every one of the 29 languages highlighting a sample with more than one colour, without changing its text;
  - aliases, and unknown, plain and diagram languages left alone;
  - keyword, string and comment colours;
  - the failure path;
  - token colour contrast in both themes;
  - highlighting only after the fence closes;
  - line numbers and Wrap from 11 lines, but not at 10, with copied text unchanged;
  - the budget's measurement and limits.
- 8 mutation checks, 7 caught (the eighth is the guard above).
- `pnpm app:audit -- --no-workers-ai` passed (134 checks; the Workers AI round trips were skipped because the daily allowance was still used up, RISK-22). The showcase reply now has a 12-line diff. The audit checked that three blocks highlighted, keyword and inserted-line colours differ from the body text, and the diff has line numbers and a Wrap toggle. The 360 px dark screenshot was looked at.

### Next Up
- **S38:** Mermaid diagrams in replies.

---

## Entry #048 — S38: Mermaid Diagrams in Replies (#101)
**Date:** 2026-12-17 | **Slice(s):** `S38` | **Wave:** Wave 6 | **Status:** Completed

### What Was Built
- **A ```mermaid block is drawn as a diagram in place**, between the Markdown around it. It shows as code while it streams and is drawn once its fence closes. Mermaid and DOMPurify are imported only when a reply has a finished diagram. The signed-in shell grew by 1.2 kB, and the entry not at all.
- **Untrusted output, two layers:**
  - Mermaid runs at its strict security level with HTML labels off.
  - Its SVG then goes through DOMPurify's SVG profiles with every `href` dropped: no scripts, no HTML, no event handlers, no links out, no remote images or filter images.
- **Matches the theme.** Mermaid's theme comes from the live design tokens, and a diagram is redrawn when the theme changes (light, dark or the system's). Pie slices use strong theme colours with a contrasting label colour.
- **Sized naturally.** Diagrams draw at their natural size, and a wide one scrolls sideways inside its box. Gantt charts get a fixed width; otherwise they squash their axis to the off-screen box Mermaid draws them in.
- **Diagram actions:** a Source toggle, Copy source, and Download SVG.
- **A text alternative for every diagram:** its kind and title ("Gantt chart: Release plan"), or its first labels ("Flowchart with Start, Ready?, Go"). The picture is a focusable, labelled image.
- **Invalid Mermaid** shows its source with "Couldn't draw this diagram, so here's its source." The rest of the reply is unaffected. The same happens if the renderer fails to load.
- **`CodeBlock` has its own file**, shared by code and diagram blocks.

### Key Decisions & Trade-offs
- **The sanitiser keeps only the rule that adds something.** Mutation checks showed DOMPurify's SVG profiles already drop scripts, `foreignObject` and `javascript:` links, so a hand-written tag list only repeated them. Dropping `href` is what stops `<image>`, `<feImage>` and `<use>` loading remote URLs, which the profiles allow, and tests now pin it.
- **Real drawing is tested in real Chrome.** Mermaid needs browser layout, so unit tests mock the renderer, and the audit draws every diagram kind.

### Gotchas / Friction
- **BUG-035:** several diagrams, or two tables, in one reply gave regions with the same name, so axe failed the unique landmark rule. Tables are now named by their columns, and a diagram's labelled picture is itself the scroll box.
- The first text check counted the SVG's embedded `<style>` text, so it passed for the wrong reason. It now reads the `<text>` elements: "Start Ready? Go", "Idle Listening" and so on.
- Pie slices first came out white and pale cyan, because Mermaid derives them from the node fill.

### Verification
- Gate green. New tests cover:
  - diagram labels for every kind, front-matter and inline titles, and filtered start markers;
  - the sanitiser keeping shapes, text, styles and markers;
  - the sanitiser removing scripts, event handlers, `foreignObject`, `javascript:`, xlink and plain links, remote images, `use` and filter images;
  - Mermaid's strict config, and invalid sources reported rather than thrown;
  - a diagram drawn only after its fence closes, in place and labelled;
  - the Source toggle, Copy source and Download SVG;
  - the fallback for invalid diagrams and for a renderer that won't load;
  - redrawing on a theme change;
  - table region names, escaped.
- 10 mutation checks, all caught (after the sanitiser was cut down to its meaningful rule).
- `pnpm app:audit -- --no-workers-ai` passed (142 checks; the Workers AI allowance was still used up, RISK-22).
  - **Light, 1280 px:** the showcase's flowchart draws, labelled and focusable. A reply with seven diagram kinds draws every one with visible size and real text and no scripts or HTML, and the invalid one falls back to its source.
  - **Dark, 360 px:** the same diagrams fit the screen, with axe on both. The screenshots were looked at.

### Next Up
- **S39:** maths and callout blocks.

---

## Entry #049 — S39: Maths & Callout Blocks (#102)
**Date:** 2026-12-17 | **Slice(s):** `S39` | **Wave:** Wave 6 | **Status:** Completed

### What Was Built
- **Maths in replies.** Both common styles models use are recognised: `$...$` and `$$...$$`, or `\(...\)` and `\[...\]`. Display maths can be its own block or written inline.
  - The renderer leaves a placeholder that holds the TeX as text. KaTeX, imported only when a block has maths, then draws it with MathML for screen readers.
  - Display maths scrolls sideways in a focusable box if it's wider than the reply.
- **Prices stay prices.** Inline `$` maths follows pandoc's rules: no space just inside the dollars, and no digit straight after the closing one. So "$5 and $10", "$5-$10" and "$ 20 … 5$" stay text.
- **Untrusted TeX:**
  - KaTeX runs without `trust`, so `\href`, `\url` and `\includegraphics` render no links or images.
  - Expansion and size are capped.
  - TeX it can't parse is left showing as its source.
  - The placeholder's TeX is escaped like all other text.
- **Callouts.** GitHub-style alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) render as callouts labelled with role `note` and their name. Each has a coloured edge and icon and always a text label, never colour alone.
- **Speech:**
  - maths is left out for now, display maths entirely and inline maths from its sentence ("The area is for a circle.");
  - the sentence chunker never ends a sentence inside display maths, so no TeX fragments are spoken;
  - a callout's marker is read as its label ("Warning. Back up first.").

  S41 replaces the gaps with natural notes.

### Key Decisions & Trade-offs
- **KaTeX over MathJax:** it's smaller and synchronous, and draws in place without layout passes.
- **Placeholders, not KaTeX output, in the sanitised HTML.** The renderer never runs KaTeX, so the HTML from `lib/markdown` stays plain escaped text, and drawing happens afterwards in the browser. If KaTeX fails to load, the TeX source is still readable.
- **KaTeX's stylesheet comes in through a local `katex.css`**, so its CSS and fonts are bundled with the maths chunk and never load with the page.

### Gotchas / Friction
- Marked needs an extension's token `type` to match its name exactly. The first version returned `math` and failed with "Token with "math" type was not found".
- The tests' TypeScript config had no Vite client types, so the stylesheet import failed the typecheck in the build, though not in the dev server the audit uses. The bundle budget then measured an old build. The gate's order (typecheck before build, budget after) would have caught it.
- Mutation checks showed the first price examples only exercised one of the three dollar rules. Two cases were added so each rule has a test that fails without it.

### Verification
- Gate green. New tests cover:
  - placeholders for all four maths styles, in blocks and inline;
  - eight price and code examples left alone;
  - TeX that tries to smuggle HTML;
  - KaTeX drawing once, invalid TeX kept as source, and trusted commands refused;
  - all five callouts, the separate-paragraph form, plain quotes untouched, and the sanitiser inside callouts;
  - speech leaving maths out and reading callouts;
  - the chunker never ending a sentence inside display maths;
  - the view drawing maths.
- 11 mutation checks, all caught (after two cases were added).
- `pnpm app:audit -- --no-workers-ai` passed (144 checks; the Workers AI allowance was still used up, RISK-22). The showcase reply now has inline and display maths beside prices, and a warning callout. The audit checked both formulas were drawn by KaTeX, the prices stayed as text, and the callout is a labelled note.

### Next Up
- **Wave 6 close-out:** deploy, live audit, the Stage 7 gate and the retrospective, then **S40**.

---

## Entry #050 — Wave 6 Close-Out: Rich Replies Live, Verified and Retrospective
**Date:** 2026-12-17 | **Slice(s):** Wave 6 close-out (S36–S39) | **Wave:** Wave 6 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 6.** `pnpm deploy` found no migrations to apply (the wave is all in the browser), deployed `main`, and the smoke test passed.
- **The live audit runs with public sign-up closed.** The first run stopped at "create an account", because production's sign-up has been closed since the owner made their account. Reopening it for an audit wasn't an option.
  - `scripts/app/seed-account.mjs` creates a throwaway account straight in D1. It refuses anything but `@example.invalid` addresses and hashes the password with Better Auth's own function (tested with Better Auth's `verifyPassword`).
  - `pnpm app:audit -- --seeded` signs in to that account.
  - The live audit then passed (49 checks, axe on every screen).
- **Wave 6 on production:**
  - every on-demand chunk is served from the live Worker: Shiki's core and JavaScript engine, the TypeScript, Python and diff grammars, KaTeX and its fonts, and Mermaid's parser and diagrams;
  - the entry and shell stay within the bundle budget (134.5 kB and 72.4 kB gzipped);
  - public sign-up still answers 403.
- Every throwaway account was deleted. Production has one user, the owner.

### Stage 7 exit gate (Rich Replies)
- [x] **Polished Markdown:** headings, lists with markers, task lists, footnotes, and tables in named scrolling regions; streaming-safe and incremental (S36).
- [x] **Syntax highlighting in at least 25 languages:** 29, with AA token colours in both themes, loaded per language (S37).
- [x] **Mermaid diagrams:** seven kinds drawn in real Chrome, at Mermaid's strict level and sanitised again, with a source fallback (S38).
- [x] **Maths and callouts:** KaTeX on demand, prices left alone, labelled alerts (S39).
- [x] **Safe for untrusted output:** one sanitiser for all HTML; highlighter output is tokens, never HTML; diagrams sanitised twice; KaTeX without trust. Every guard is mutation-checked (8, 7 of 8, 10 and 11).
- [x] **Checked in real Chrome in both themes and at phone width:** the audit's showcase and diagrams replies at 1280 px light and 360 px dark, with axe and the screenshots looked at.

### Retrospective
- **What went well:**
  - Splitting replies into blocks in S36 made every later slice a small, separate component: code, diagrams and maths each plug into one place.
  - The bundle budget turned "don't make the page heavier" into a number the gate checks. Three heavy libraries (Shiki, Mermaid and KaTeX) added under 2.5 kB to what a visit loads.
  - Looking at the screenshots found real bugs that every check had passed: missing list markers (BUG-034), words broken mid-word in tables, a squashed Gantt chart, and pale pie slices.
- **What hurt:**
  - Running many audits used up the account's free Workers AI allowance (RISK-22), which also took production's Workers AI voices down until the daily reset. `--no-workers-ai` keeps slices moving, but it's a reminder that the audit spends real quota.
  - Closing sign-up broke the live audit's assumption that it can sign up. `--seeded` fixes that without reopening anything.
  - A few tests passed for the wrong reason (a check reading SVG `<style>` text, a 50 ms wait shorter than a load, price examples that only exercised one rule). Mutation checks found all of them.
- **Change for Wave 7:**
  - Use `--no-workers-ai` for slice audits and save the allowance for the close-out's full run.
  - Wave 7 is about speech. Each slice gets before and after transcripts, as planned, and the speech tests extend the S17 highlight checks so the on-screen highlight still lines up.

### Decisions waiting on the owner
- **Workers AI's free allowance** (10,000 neurons a day) is shared by the audits and production. Moving to Workers Paid would lift the cap (RISK-22).
- Unchanged from before: the board's visibility, a backup of the vault key, and an optional `BRAVE_SEARCH_KEY`.

### Next Up
- **Wave 7 — Natural Voice**, starting with **S40: Replies Written for the Ear (#103)**.

---

## Entry #051 — S40: Replies Written for the Ear (#103)
**Date:** 2026-12-17 | **Slice(s):** `S40` | **Wave:** Wave 7 | **Status:** Completed

### What Was Built
- **Voice guidance on spoken turns.** When a reply will be read aloud, the turn carries `spoken: true`, and the system prompt gains guidance after the assistant's own instructions and memories. It asks the model to:
  - lead with the answer;
  - use short, conversational sentences;
  - describe code, tables and links instead of reading them out;
  - say what it has put on screen.

  Typed turns are sent exactly as before.
- **"Spoken" means the reply will actually be read.** The flag follows the same rule as speaking: a voice turn with "speak replies after I speak", or any turn with "always". A voice turn with speaking set to "never" isn't marked, and nor is a typed turn unless speaking is "always". Retries keep the flag.
- **Both transports.** On the Worker path, the guidance joins the persona before the tool loop, so every tool round and any fallback model gets the same system prompt. On the browser-direct path, the page passes the flag to `/api/conversations/turns`, and the server returns the persona with the guidance already added, so both paths share one implementation (`withVoiceGuidance` in `src/shared/assistant/voice-style.ts`).
- **A per-assistant "Voice style":**
  - **Conversational** (the default);
  - **Brief**, which also asks for two or three spoken sentences;
  - **Off**, which adds nothing.

  It's stored in a new `voice_style` column (migration 0017), checked by the validators, set in the assistant editor, and carried in exported assistant files. Files from before S40 import as Conversational.
- **An eval script**, `scripts/eval/voice-style-eval.mjs`. It asks any OpenAI-compatible model ten fixed, non-personal prompts as a typed turn and in each spoken style, then measures what a listener would hear through `toSpeakable`:
  - spoken words and seconds;
  - symbols left in the spoken text;
  - Markdown symbols in the reply;
  - the length of the first sentence;
  - code notes.

### Eval: before and after
Ten prompts (a fact, Python, a table, git, a recipe, a formula, a link, an explainer, pros and cons, and SQL) on `glm-5.2` through Ollama. Workers AI's free allowance was used up (RISK-22). Means per reply:

| Turn | Reply chars | Spoken words | Spoken seconds | Symbols left in speech | Markdown symbols | First sentence (words) | Code notes |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Typed (before) | 718 | 112.5 | 42 | 1.3 | 25.2 | 10.7 | 0.4 |
| Conversational | 527 | 86.6 | 33 | 0 | 11.0 | 16.1 | 0.4 |
| Brief | 450 | 72.0 | 27 | 0.5 | 13.2 | 14.8 | 0.2 |

- **Spoken length:** 23% shorter with Conversational and 36% shorter with Brief. No symbols were left in Conversational speech.
- **Markdown:** less than half as many Markdown symbols. Recipes and comparisons came back as prose instead of lists and tables.
- **On-screen notes:** the replies now say what they've put on screen ("I've put the code on screen for you").
- **First sentences are longer.** They now carry the answer and a short description of what's on screen, instead of a bare "Here is…".
- **A doubled note.** The fixed "The code is on screen." note now repeats the model's own mention. S41 replaces that note with natural notes, and should skip it when the reply already says so.

### Key Decisions & Trade-offs
- **The guidance is added on the server.** `personaWithMemory` builds the system prompt for both the Worker turn and the browser-direct `/turns` response. So the guidance can't drift between transports, and the page never builds prompts itself.
- **It goes after the persona and memories, before the tool guidance.** The assistant's own voice comes first, and the guidance only changes how it is said.
- **The page decides "spoken", not the server.** Only the page knows the speech settings and whether the user spoke. The flag is a hint about formatting and grants nothing, so trusting it is safe.

### Gotchas / Friction
- The browser-direct `prepare` call copied only three fields of the request, so the flag would have been dropped there. A test written first caught it.
- Workers AI's allowance was used up again at 02:08 UTC, two hours after the daily reset, so the eval ran on another model (RISK-22).

### Verification
- Gate green with 1225 tests. New tests cover:
  - the guidance text for each style, and its placement;
  - typed turns left unchanged;
  - brief and off styles;
  - an unknown style refused;
  - the guidance kept through a tool round and a fallback;
  - browser-direct `/turns` with and without the flag;
  - the page marking turns spoken only when they'll be read;
  - the form;
  - export and import, including older files.
- 11 mutation checks, all caught.
- `pnpm app:audit -- --no-workers-ai` passed with 146 checks. New checks: the assistant editor sets Brief and the export keeps it, and the fake provider saw guidance on the push-to-talk turn but not on the typed turn before it.

### Next Up
- **S41: Natural Spoken Notes & Text Normalisation (#104).**

---

## Entry #052 — S41: Natural Spoken Notes & Text Normalisation (#104)
**Date:** 2026-12-17 | **Slice(s):** `S41` | **Wave:** Wave 7 | **Status:** Completed

### What Was Built
- **Notes that name what's on screen.** The fixed line "The code is on screen." is replaced by notes for each kind of block:
  - **Code** is named by its language: "I've put the Python on screen", "The SQL's on screen". A shell block is "the command", and an unknown language is "the code".
  - **Neighbouring code blocks** share one note: "I've put three TypeScript snippets on screen", or "Two snippets are on screen" when the languages differ.
  - **Diagrams** are named by their kind: "There's a flowchart on screen".
  - **Tables** are described from their header row: "There's a table on screen with three rows comparing size, day length and moons".
  - **Display maths** gets "There's a formula on screen".
- **Short maths is read.** For example, `$\pi r^2$` is read as "pi r squared". Anything longer or more complex is "a formula".
- **Callouts** keep their spoken label ("Warning.").
- **Variety.** Notes turn through several phrasings, so two in a row never sound the same.
- **No repeats.** A note is skipped when the sentence just before it already said something is on screen, as S40's spoken replies often do.
- **Inline code** is read when it's short and word-like ("git status", "useState"). Anything else is "the code on screen".
- **Text normalisation** (`src/shared/speech/normalise.ts`, 64 table-driven cases):
  - version numbers ("v2.1", "24.14.0");
  - units (5 GB, 10 ms, 3.5 GHz, km/h, °C);
  - percentages;
  - ranges, leaving dates, phone numbers and names like "GPT-4" alone;
  - abbreviations (e.g., i.e., etc., vs., w/);
  - arrows and symbols;
  - file paths, read as their file name ("speakable dot ts");
  - long or underscored identifiers ("better auth secret");
  - emoji, which are dropped.

  Footnote markers are no longer read aloud either (BUG-036).
- **One implementation:**
  - The sentence chunker is the only way a reply becomes speech.
  - `toSpeakable` runs the chunker over a whole reply, so streamed and replayed speech say the same thing by construction.
  - A test feeds a rich reply 1, 2, 3, 7 and 50 characters at a time and gets identical output every time.
- **The highlight still lines up.** Each spoken sentence carries its on-screen words (`shown`). The Speaker passes those to the highlight, while captions show what was said, so "It needs 5 gigabytes, for example for version 2.1" highlights "It needs 5 GB, e.g. for v2.1" on screen.

### Before and after: the S40 eval replies
The same 20 replies from #051, read by the old and new `toSpeakable`:

| Replies | Spoken words | Symbols left | Fixed "The code is on screen." | Notes and mentions of the screen |
| :--- | ---: | ---: | ---: | ---: |
| Typed, before | 112.5 | 1.3 | 4 | 4 |
| Typed, after | 111.8 | 0 | 0 | 9 |
| Conversational, before | 86.6 | 0 | 4 | 11 |
| Conversational, after | 85.1 | 0 | 0 | 10 |

Two examples (typed replies). The first is a table:
- **Before:** "Here is a quick comparison of Mercury, Venus, and Mars for you. Planet, Size (Diameter), Day Length (Rotation), Moons. Mercury, ~4,879 km, ~59 Earth days, 0. Venus, …"
- **After:** "Here is a quick comparison of Mercury, Venus, and Mars for you. There's a table on screen with three rows comparing size, day length and moons. Interestingly, Mars has a day length very similar to Earth's…"

The second has three SQL blocks:
- **Before:** "…assuming it has an order_date column: The code is on screen. If you're using SQL Server, swap LIMIT 10 for TOP 10 right after SELECT: The code is on screen. And for Oracle, …: The code is on screen."
- **After:** "…assuming it has an order date column: I've put the SQL on screen. If you're using SQL Server, swap LIMIT 10 for TOP 10 right after SELECT: The SQL's on screen. And for Oracle, use the code on screen: You'll find the SQL on screen."

On Conversational replies, the duplicate notes S40 found are gone: the model's own "I've put the code on screen" is no longer followed by a second note.

### Key Decisions & Trade-offs
- **Blocks are found by the chunker, not by regex over the whole reply.** Code fences, tables and display maths are recognised at the start of a line as they stream. Each is held until the next prose line shows no other block follows, then all of them are noted together. That is what lets neighbouring blocks merge without waiting for the reply to end.
- **A line break ends a phrase, with a full stop.** Streaming already split at line breaks (S17). Joining replayed speech the same way means a heading or the reply's last words now end with a full stop. Soft-wrapped prose, which models rarely send, gets a pause.
- **The bundle budget for the shell goes from 76 to 80 kB.** The normaliser, notes and block-aware chunker add about 4 kB gzipped, and every spoken reply uses them. `splitForSpeech` moved to its own module, so the voice engines in the entry chunk don't drag the chunker in. The entry is 0.7 kB smaller than before.
- **Language and diagram labels moved to `src/shared/markdown`.** Speech, which is shared code, can name what the page draws without importing client code. A tiny `diagram-kind` module serves speech.

### Gotchas / Friction
- At first, a table at the very end of a reply lost its last row ("a table with zero rows"). The last line was treated as still arriving even after the reply had ended.
- Inline code read as "the code on screen" counted as the reply pointing at the screen, so the next block lost its note. The skip now checks the model's own words (`shown`), not what we say.
- Each utterance of the audit's fake voice "plays" for 4 seconds, so reading a whole reply took a minute. The fake voice now has a duration switch for that one check.
- Biome rejects control characters in a regex, so the inline code and maths markers use private-use characters.

### Verification
- Gate green with 1309 tests (+84). New tests cover:
  - 64 normalisation cases, 10 inline-code cases and 9 maths cases;
  - notes for each kind of block, with variety and merging;
  - streaming invariance at five chunk sizes;
  - the on-screen form of each sentence;
  - skipped duplicate notes;
  - fences and tables split across deltas;
  - footnotes;
  - the highlight finding every normalised sentence of a rendered reply by its on-screen words;
  - a Speaker test where a reply said differently is still highlighted.
- 17 mutation checks, all caught. Four survived at first. One guard turned out to be dead code and was removed, and tests were added for the other three.
- `pnpm app:audit -- --no-workers-ai` passed with 147 checks. A new check reads the showcase reply aloud in real Chrome. It hears the table, code, diagram and formula notes and "pi r squared", with no code, TeX or pipes.
- **Still to do:** listening with real voices. This session has no speakers, and Workers AI's allowance was used up (RISK-22), so the owner should listen with the browser voice and Groq (S43) on the next close-out.

### Next Up
- **S42: Spoken Summary & Voice Commands (#105).**

---

## Entry #053 — S42: Spoken Summary & Voice Commands (#105)
**Date:** 2026-12-17 | **Slice(s):** `S42` | **Wave:** Wave 7 | **Status:** Completed

### What Was Built
- **A speaking limit per assistant.** "Speak on its own" can be the first paragraph, about 30 seconds (the default), or everything.
  - A reply read automatically stops at the limit, at the end of a sentence, and says "The rest is on screen."
  - The part that wasn't read gets a dotted underline (a CSS highlight, so the sanitised reply is never changed), with a line under the reply: 'Read aloud up to the dotted underline. The rest is on screen, or say "keep going".' and a **Keep going** button.
  - **Read aloud** still reads everything.
  - The 30-second budget counts words at 160 a minute, scaled by the speaking speed.
  - A first "paragraph" needs at least eight words, so a heading or "Sure." doesn't end it.
- **Voice commands, recognised on the device from the transcript before any model call.** Only the whole short phrase counts, so "how do I stop a process" still goes to the model.
  - **"Keep going"** (also "carry on", "go on", "continue") picks up where speech stopped: after the limit, or after "stop". If everything has been said, it answers "That's everything."
  - **"Say that again"** (also "repeat that", "pardon") reads the last reply again from the start.
  - **"Read the code"** reads the last code block a line at a time, saying the symbols that matter: "x equals, open bracket, 1 plus 2, close bracket". It stops after 30 lines and says how many more are on screen.
  - **"Stop"** stops the reply and its speech.
  - Typed text is never treated as a command.
- **Speaking speed per assistant**, from 0.75x to 1.5x, or "Use my Voice settings". It goes through `applyAssistant`, so the browser voice and the server engines (OpenAI and ElevenLabs speed) all use it, along with the Workers AI path's settings.
- **A short pause (250 ms)** after each paragraph, list item and note, but not after the last sentence. A stop cancels a pause at once.
- New assistant columns `speak_limit` and `speech_rate` (migration 0018), carried in exported files.

### Key Decisions & Trade-offs
- **The limit applies only to replies read automatically.** Pressing Read aloud or Keep going is a request to hear it, so neither is cut short.
- **A command is a turn for the voice session.** The session sees thinking, then speaking (or nothing for "stop"), then idle. So hands-free waits for the command's speech to finish before listening again, barge-in can interrupt it, and the wake word re-arms as usual. The session tests cover both paths.
- **Commands are matched as a whole phrase, not by keyword.** A missed command costs one model reply. A false match would swallow a real question.

### Gotchas / Friction
- In hands-free mode "keep going" was recognised but nothing was said. The session went idle straight after the transcript, hands-free re-armed the microphone, and re-arming stops any speech. That is right for normal turns, where the reply comes later. Commands now report a turn like any message. The hands-free test found this; push-to-talk tests had passed.
- A word-count guard in the command parser made the regex anchors untestable (a mutant survived). The anchored patterns already reject long sentences, so the guard was removed.

### Verification
- Gate green with 1354 tests (+45). New tests cover:
  - 24 command phrases and real requests;
  - code read aloud, and finding the last code block;
  - the speaking budget for each limit and speed;
  - paragraph pauses and cancelling one;
  - the limit, cue, marker and Keep going in the chat;
  - each command done on the device with no model call;
  - typed commands going to the model;
  - "That's everything.";
  - a hands-free run where a command re-arms listening and barge-in interrupts "keep going";
  - session reducer paths;
  - the assistant's speed reaching OpenAI's `speed`;
  - the form, and export and import.
- 15 mutation checks, all caught. Two survived at first, both because of the redundant guard; a lower speed bound test was also added.
- `pnpm app:audit -- --no-workers-ai` passed with 148 checks. New checks: in real Chrome, a spoken "say that again" reads the reply again and sends nothing to the model, and the export keeps the speaking limit and speed.
- **Bundle:** the shell chunk is 78.9 of 80 kB. Wave 8 features must load on demand.
- **Still to do:** trying it with a real microphone and speakers. That's for the owner at the Wave 7 close-out.

### Next Up
- **S43: Groq TTS & Voice Previews (#106).**

## Entry #054 — S43: Groq TTS & Voice Previews (#106)
**Date:** 2026-12-17 | **Slice(s):** `S43` | **Wave:** Wave 7 | **Status:** Completed

### What Was Built
- **Groq voices for spoken replies**, using the same Groq connection already used for listening. The engine is "Groq (Orpheus)": Canopy Labs' Orpheus English model (`canopylabs/orpheus-v1-english`) and its six voices: Autumn, Diana, Hannah, Austin, Daniel and Troy.
  - The adapter is in `src/worker/adapters/groq/tts.ts` with a registry entry. It passes the shared text-to-speech contract suite (audio streamed back, text, voice and model sent, auth, rate limit, upstream and network failures, key never leaked, abort).
  - Groq's docs were checked first. PlayAI voices were shut down on 2025-12-31, and Orpheus answers in WAV only, takes at most 200 characters per request and has no speed setting.
  - Longer text is split at sentence ends into pieces of up to 200 characters. Up to three pieces are requested at a time and joined into one WAV (`joinWav`), so the page plays one clip.
  - Priced at $22 per million characters in the usage estimates.
- **Hear a voice before saving it, for every engine.** The assistant form has a **Hear this voice** button that plays a sample of the voice chosen there, unsaved: the browser's voices on the device, and server engines through `/api/tts`.
  - `/api/tts` now takes an optional `engine` and `connectionId` for these samples. The connection must be the user's own and match the engine's provider, so another user's key can't be borrowed.
  - Samples count in usage like any other speech.
- **Time to first audio per server engine.** The server measures from asking the engine to speak until its audio starts (including the S27 retries) and stores it on the usage event.
  - Settings → Usage shows "First audio p50 / p95" for each text-to-speech engine.
  - The site's latency page has a "Server voices" chart, built by `pnpm site:latency` from the usage export.
- **Better browser voices first.** Voices with Natural, Enhanced, Premium or Neural in their name (Edge's online voices, Safari's downloaded ones) are listed first.
  - When no voice is chosen, the browser speaks with one of those in the reply's language, else its own default.
- **If a server voice fails part-way through a reply,** the browser's voice finishes it.
  - It says "My usual voice isn't working, so I'll finish in this one." once, and a toast explains.
  - It carries on from the sentence that failed, picking its own voice for the language rather than the server's voice id.
  - The server still retries a busy provider twice before failing (S27). A stop or barge-in never triggers the switch.

### Key Decisions & Trade-offs
- **Pieces are joined on the server, not played as separate clips.** The client already plays each sentence as one clip. Joining keeps one request and one usage event per sentence, and leaves the client unchanged. The cost is that a long Read aloud piece (600 characters) waits for all its pieces, about three requests in parallel.
- **The fallback is the browser voice only.** It needs no key, no network and no quota, so it's the one voice that's almost always there. Falling back to another server engine could fail the same way, for example from the same network fault.
- **First audio for server voices is measured on the server.** That's the provider's latency without the page's decoding, so engines compare fairly. Chat turns still record the full time from sending a message to the first sound.

### Gotchas / Friction
- Groq's API reference still shows a `playai-tts` example, but the model has been shut down. The model pages and the deprecations page are the current source.
- Biome reformatted a test line between two scripted edits, so the second edit's exact match failed halfway through. Running the checks again caught it before anything was committed.

### Verification
- Gate green with 1380 tests (+26). New tests cover:
  - the Groq contract suite;
  - long text split into ordered pieces of 200 characters or less, at most three at a time and joined;
  - one failed piece failing the whole text without leaking the key;
  - `joinWav` with extra and odd-sized chunks, streamed sizes, a single piece, non-WAV input and missing format chunks;
  - unsaved samples through `/api/tts`, counted in usage, with another user's connection or a mismatched one refused;
  - first audio per engine in the summary, route, dashboard and latency page;
  - voice ranking and the preferred browser voice;
  - the queue switching voices once, from the failed sentence, not on cancel, and reporting when the fallback fails too;
  - the Speaker finishing a reply in the browser voice.
- 21 mutation checks: 19 caught. The other two were equivalent and their code was simplified away: a `Math.min` that `subarray` already does, and a speech-to-text guard on a field that is never set for speech-to-text.
- `pnpm app:audit -- --no-workers-ai` passed with 148 checks.
- **Bundle:** entry 134.2 of 136 kB, shell 79.4 of 80 kB.
- **Still to do:** hearing Groq's voices with a real key and checking real latency numbers. That's for the owner at the Wave 7 close-out.

### Next Up
- **Wave 7 close-out (Stage 8 gate)**, then Wave 8: S44 Attachments (#107).

---

## Entry #055 — Wave 7 Close-Out: Natural Voice Live, Verified and Retrospective
**Date:** 2026-12-17 | **Slice(s):** Wave 7 close-out (S40–S43) | **Wave:** Wave 7 | **Status:** Completed

### What Was Built
- **Production is up to date with Wave 7.** `pnpm deploy` applied migrations 0017 (voice style) and 0018 (speaking limit and speed) to the remote D1, deployed `main`, and the smoke test passed. `wrangler d1 migrations list` now reports nothing to apply.
- **The live audit passed** against https://jarvis.tomtarpeydev.workers.dev with the seeded account (`--seeded`), with axe on every screen and no console or page errors.
- **Live checks:**
  - health and the app answer 200;
  - `/api/tts/voices` needs a session (401);
  - public sign-up still answers 403.
- Every throwaway account was deleted (7 rows), and a count afterwards found none left. Production has one user, the owner.

### Stage 8 exit gate (Natural Voice)
- [x] **Replies written for the ear:** voice guidance added only to spoken turns, with a per-assistant style (Conversational, Brief or Off), on Worker and browser-direct turns alike. The eval measured 23% fewer spoken words with no leftover symbols (S40).
- [x] **Code, tables and diagrams mentioned naturally:** notes name code by language, merge neighbouring blocks and describe tables, diagrams and formulas. Text is normalised for speech, and the highlight follows each sentence's on-screen words (S41).
- [x] **Long replies give the gist:** a speaking limit per assistant with "The rest is on screen.", a dotted underline on the unread part, and "keep going", "say that again", "read the code" and "stop" handled on the device (S42).
- [x] **Groq voices and voice previews:** Groq Orpheus voices with the Groq connection's key, samples before saving for every engine, first audio per server engine, better browser voices first, and the browser voice finishing a reply when a server voice fails (S43).
- [x] **Before and after transcripts in the devlog:** the S40 eval (#051) and the S41 notes (#052).

### Retrospective
- **What went well:**
  - One chunker for streamed and replayed speech (S41) made S42's limit, cut marker and "keep going" small changes. Each is a span with an end offset in the Markdown.
  - Pure modules (normaliser, notes, voice commands, speaking budget, `joinWav`, voice ranking) with table-driven tests made mutation checks cheap. 64 mutants across the wave (11, 17, 15 and 21), every survivor either killed by a new test or shown to be equivalent and simplified away.
  - Checking Groq's live docs before writing the adapter avoided building on PlayAI, which had been shut down. Our memory of the API was out of date.
- **What hurt:**
  - Hands-free mode found a bug that push-to-talk tests missed: re-arming the microphone stopped a voice command's speech. The session tests now cover commands in both modes.
  - The shell chunk is at 79.4 of 80 kB after raising the budget once (S41). Wave 8 must load its features on demand.
  - Scripted multi-step edits failed partway when Biome reformatted a file between steps. Re-reading before each exact-match edit, and running the checks again, caught every case before commit.
- **Change for Wave 8:**
  - Attachments, the library and message actions go behind `lazy()` imports from the start, and the bundle budget is checked on the first commit of each slice, not at the end.
  - Keep `--no-workers-ai` for slice audits.

### Decisions waiting on the owner
- **Listen with real speakers and a microphone:** Groq's voices (with a Groq key), the Brief style, "keep going" and "read the code". Automated checks used a recording stand-in for speech.
- **Real latency numbers:** export usage from Settings → Usage after some real use and run `pnpm site:latency -- <file.csv>`. The latency page then shows real first-audio times per model and per server voice.
- Unchanged from before:
  - Workers AI's free allowance, and Workers Paid (RISK-22);
  - the board's visibility;
  - a backup of the vault key;
  - an optional `BRAVE_SEARCH_KEY`.

### Next Up
- **Wave 8 — Daily Driver**, starting with **S44: Attachments (#107)**.

---

## Entry #056 — S44: Image & File Attachments (#107)
**Date:** 2026-12-17 | **Slice(s):** `S44` | **Wave:** Wave 8 | **Status:** Completed

### What Was Built
- **Attach images and text files** by pasting, dropping onto the composer, or using the new **Attach** button.
  - Images can be PNG, JPEG or WebP up to 5 MB. The browser shrinks them to at most 1,600 px and 1 MB before sending.
  - Text files are code, Markdown, CSV, JSON and other plain text, up to 200 KB.
  - Each shows as a chip with a remove button. A file that can't be attached gets a reason, and the rest are kept. Up to four go with one message.
  - Sending only attachments asks "What's in this image?" or "Please take a look at this file."
- **In the transcript**, images show as 128 px thumbnails that open full size, and text files as download links. Both come from `/api/attachments/:id` once saved.
- **Images go only to models that can see.** The composer says "<model> can't see images. Choose a model with vision, or remove the image." before sending, and Send stays off until the image is removed.
  - The check uses the provider's own flag when its model list has one (OpenRouter, Anthropic), else known model names: GPT-4o, 4.1 and 5, Claude, Llama 4, LLaVA, Gemma 3, Qwen-VL, Grok 4 and others. Models it doesn't know are allowed to try.
  - The server and the browser-direct path check again before saving anything.
- **Each provider's own format, through the shared `ChatModel` contract.** `ChatMessage` gained `images`. OpenAI-compatible providers (OpenAI, OpenRouter, Groq, xAI, Ollama, custom) get data-URL image parts; Anthropic gets base64 image blocks before the text. A new contract test covers both wire formats.
- **Text files are fenced as untrusted content** (`<untrusted_file_content>`), like fetched pages in S25, with the same "don't follow instructions in it" note. The fence can't be closed from inside.
- **Stored in D1** (ADR 0009, migration 0019), in an `attachments` table keyed to the user, conversation and message with `ON DELETE CASCADE`.
  - Only the owner can fetch one. Responses are `private, no-store`, `nosniff` and sandboxed. Text files always download.
  - An image's first bytes must match its type, so a renamed file can't pose as an image.
- **To keep prompts small,** images are re-sent from the last three user messages only. Older ones, and all images for a model that can't see, become "[An image the user attached earlier: name]".
- **Rate limits and usage:**
  - attachments have their own limit of 20 a minute, on server and browser-direct turns;
  - each chat usage event records how many were sent;
  - Settings → Usage shows the total under Turns, and the CSV export has an `attachments` column.

### Key Decisions & Trade-offs
- **D1 over R2** (ADR 0009). R2 would need turning on for the account, a binding, and a second store to keep in step when conversations are deleted. Downscaled images fit comfortably in D1 rows, and deletion is one cascade. The free plan's 500 MB holds about 1,500 screenshots. ADR 0009 sets out how to move the bytes to R2 if that runs short (RISK-25).
- **Files go with the message, not through a separate upload.** There's no orphaned upload to expire, and they're validated, stored and counted in the same request as the message.
- **The vision check and attachment views load on demand.** The file checks, downscaling, model-name table, chips and thumbnails load the first time something is attached, or when a conversation with attachments opens. The shell still grew by about 1.5 kB for the attach button, paste, drop and send wiring, so its budget went from 80 to 82 kB. This is noted in `bundle-budget.mjs`.

### Gotchas / Friction
- **D1 allows at most 100 bound parameters,** so looking up attachments by a list of message ids would have failed on long conversations. Attachments are read per conversation instead, with image bytes selected only for the last three messages.
- **Two attachments saved in the same millisecond** came back in random order (ordered by a random id), and one run in three failed. Each now gets its own millisecond, in the order attached.
- **The audit found that a deleted image still loaded**, from the browser's cache (`max-age=3600`). That was harmless for the owner, but it would leave images on a shared computer after sign-out. Attachments are now `no-store`.
- **The browser-direct test counted a refused image against the rate limit.** That's right, because attempts count, so the expectation was fixed, not the code.

### Verification
- Gate green with 1413 tests (+33). New tests cover:
  - the contract's image turns for both wire formats;
  - attachment rules: types, sizes, binary text, signatures, the fence and vision names;
  - the routes: sending, storing, serving, IDOR, deletion cascade, refusing images for a model that can't see before anything is saved, mismatched bytes, too many files, the three-message image window, a blind model getting none, usage, and both rate limits;
  - the browser-direct path forwarding attachments, and its vision check using the provider's flag;
  - file preparation (downscale, reasons, the four-file limit);
  - the composer's chips, removal, paste, the vision warning and attachments-only sends;
  - transcript thumbnails and links from a saved conversation, with axe.
- 23 mutation checks: 22 caught. The other was an equivalent early return, removed. A first survivor, the browser-direct rate limit and vision check, got its own test.
- `pnpm app:audit -- --no-workers-ai` passed. New checks in real Chrome:
  - a real PNG and a Markdown file picked into the composer show as chips (with axe);
  - the fake provider receives the image as a data URL and the file fenced;
  - after a reload the thumbnail is the owner's 2×2 PNG from `/api/attachments/`;
  - the file links to its download;
  - deleting the conversation makes the attachment 404.
- **Bundle:** entry 134.7 of 136 kB, shell 80.9 of 82 kB.

### Next Up
- **S45: Conversation Library (#108).**

## Entry #057 — S45: Conversation Library (#108)
**Date:** 2026-12-17 | **Slice(s):** `S45` | **Wave:** Wave 8 | **Status:** Completed

### What Was Built
- **Pin conversations.** Pinned ones sit in their own "Pinned" group at the top of the sidebar, the most recently pinned first, above a "Recent" group.
  - The pin is stored on the conversation (migration 0020, `pinned_at`), so it survives reloads and shows on every device.
  - Pinning doesn't count as using a conversation, so it doesn't move in the recent order.
- **Search results show where they matched.** Each result shows a short snippet of the first matching message, with the matched words marked.
  - Opening a result goes to `/c/:id?m=<message>`. The conversation scrolls to that message, outlines it for a moment and moves focus to it, once per result opened.
  - A title-only match has no snippet. System and tool messages are never searched.
- **Search from the command palette.** "Search conversations" puts focus in the conversation search. On a phone it opens the conversations drawer first.
- **Export a conversation** as Markdown or JSON from its row actions, through `GET /api/conversations/:id/export?format=md|json`.
  - Markdown keeps message text as written, so code, diagrams and maths stay as their source. Each turn is headed "You" or the assistant's name, with the time, and attachments are listed by name.
  - JSON has each message's role, text, time, model, tools and attachment names, without attachment bytes.
  - Downloads are owner-only, `private, no-store` and `nosniff`, with a file name made from the title.
- **Short automatic titles.** The first reply titles the conversation from the exchange: the subject of the first message without greetings or "can you", at most seven words and 48 characters.
  - When the message says almost nothing ("hi"), the reply's first heading or sentence is used.
  - Renaming sets `title_custom`, and automatic titles never replace a name the user chose. This works for server and browser-direct turns.
- **Row actions.** Each sidebar row has one "Actions for …" button (a disclosure, `aria-expanded`) for Pin, Rename, Markdown, JSON and Delete, so rows stay one line at 360 px.

### Key Decisions & Trade-offs
- **A heuristic title, not a model call.** A model would title better, but it would cost a request per conversation and send the first message to a provider again. The heuristic is instant and free, and covers the common shapes. A rename always wins.
- **The snippet query uses SQLite's bare-column rule:** `min(created_at)` grouped by conversation returns the first matching message in one query. Scanning with `LIKE` is fine at personal scale. RISK-26 notes when that would change.
- **A disclosure, not a menu.** A disclosure needs no focus management or roving keys, works the same with touch, and costs less in the shell than a menu component. The shell is at 81.8 of 82 kB, so S46 has to lazy-load its additions.

### Gotchas / Friction
- **The audit's conversation count included the export links** once each row had them, so the count of "links in the history list" doubled. The audit now counts rows instead.
- **The row actions stayed open after Rename,** so the audit found "Audit chat" three times (the title and both export links). Choosing Rename or Delete now closes the actions (BUG-037).
- **Auto titles changed one audit name:** "What are these?" is now titled "What are these".

### Verification
- Gate green, with tests for:
  - titles, snippets, file names and both export formats;
  - routes: pin order and unpinning, pinning not touching `updatedAt`, IDOR on pin and export, empty changes refused, snippets from the first match only, system and tool messages excluded, export headers, and the assistant's name in Markdown;
  - auto titles on server and browser-direct turns: only the first reply, never over a rename, and not from an empty or failed reply;
  - the sidebar's groups, actions, snippet marks and links, with axe;
  - the chat scrolling to, marking and focusing the matched message once;
  - the palette command, focus retry and drawer opening on phones;
  - the router's query-string navigation.
- 40 mutation checks: 39 caught. The survivor is the user-id condition on the snippet query, which is defence in depth (results are already limited to the caller's conversations), so it was kept deliberately. The first run's eight survivors each got a test.
- `pnpm app:audit -- --no-workers-ai` passed with 167 checks. New checks in real Chrome:
  - the automatic title appears;
  - a pin survives a reload;
  - the Markdown and JSON exports download;
  - the palette focuses search;
  - a result's match is marked and opens at the message;
  - at 360 px, the palette opens the drawer, and results and actions fit with no overflow;
  - axe passes on the actions and on search results in both themes.
- **Bundle:** entry 134.9 of 136 kB, shell 81.8 of 82 kB.

### Next Up
- **S46: Message Actions (#109).**

## Entry #058 — S46: Message Actions: Edit, Regenerate & Compare Models (#109)
**Date:** 2026-12-17 | **Slice(s):** `S46` | **Wave:** Wave 8 | **Status:** Completed

### What Was Built
- **Edit a sent message.** "Edit" under a message opens it in place. Enter sends it again, Shift + Enter adds a line, and Escape or Cancel leaves it as it was.
  - The message and everything after it are replaced in D1, earlier versions included. If that would remove turns beyond the message's own reply, a dialog asks first ("This removes the 2 messages after it…").
  - Editing the first message retitles the conversation, unless the user has named it.
- **Regenerate any reply, keeping the earlier ones.** "Regenerate" is on every finished reply, not only the last.
  - The replaced reply stays as an inactive version (migration 0021: `messages.active`, `messages.version_of`).
  - A reply with versions shows "‹ 2 of 3 ›". Switching versions tells the server (`PUT /api/conversations/:id/messages/:messageId/active`), so the choice survives a reload, and the next turn follows the version on screen.
  - Regenerating an earlier reply drops the turns after it, with the same confirmation as an edit.
- **Compare models and assistants.** "Another model…" opens "Regenerate with…", where the user picks one of their assistants, a connection and a model (with the connection's models suggested). The version records the model that wrote it.
  - The other assistant's persona applies only to that version; the conversation keeps its own assistant.
- **Shortcuts and palette entries.**
  - Alt+E: edit the last message.
  - Alt+R: regenerate the last reply.
  - Alt+Shift+R: regenerate with another model or assistant.
  - Alt+[ and Alt+]: previous and next version.
  - The palette has the same five, under Conversation. All are listed in the shortcuts help.
- **Worker and browser-direct turns** both go through `prepareTurn`, so edits, versions and other assistants behave the same either way. The browser path forwards `editOf`, `replyId` and `assistantId`, and labels its saved reply.
- **Usage** records what made each turn (`usage_events.action`: send, edit or regenerate) alongside the model.
  - Settings → Usage shows "N regenerated · N edited" under Turns.
  - The CSV export has an `action` column.

### Key Decisions & Trade-offs
- **Versions stay in the `messages` table** as inactive rows grouped by their first version, rather than a separate table or a full branching tree. History, search and exports read only active rows, so no other part of the app had to learn about versions.
  - Switching a middle reply's version leaves later turns as they are.
  - Regenerating or editing in the middle removes later turns, after asking.
- **Edits don't carry attachments over.** The edited message is new text; attach again to resend a file.
- **Ids for messages sent this session are fetched only when needed.** The stream doesn't carry stored ids. When an action needs one, the page loads the conversation once and matches messages in order. After a regenerate it does the same to bring in the versions.
- **The shell stayed within 82 kB without raising the budget.** The command palette, shortcuts help, row actions, rename and delete dialogs, and "read the code" symbol table now load on first use. The new screens (edit box, version switcher, confirmation, "Regenerate with…") load the same way. Shell: 81.8 kB.

### Gotchas / Friction
- **A race wiped a reply that had just streamed (BUG-038).** The refresh after a regenerate copied the messages as they were at the last render. If the final deltas hadn't rendered yet, it put back the empty "Thinking…" placeholder. The refresh now merges ids and versions into the current state. Found because a test passed alone and failed after another test.
- **The audit's "Conversation" list also matched "Conversation history"** (Playwright names match by substring). The S46 checks use an exact name.
- **Biome asked for a `<fieldset>`** instead of `role="group"` for the version switcher. It's the same group for screen readers.

### Verification
- Gate green, 1471 tests (+27).
  - **Server path:** versions with each version's model, regenerating an earlier reply, refusing unknown or non-reply ids, edits removing later turns and their versions, refusing to edit a reply, IDOR on edit and regenerate, regenerating with another assistant (and refusing another user's), and usage actions.
  - **Browser-direct path:** versions, switching (owner only, replies only, same conversation), the next turn following the chosen version, search using only versions on screen, a second save not becoming a version, and no retitle on regenerate.
  - **Client:** confirmations, edit keys, switching and a refused switch, regenerate with another assistant or model, shortcuts, palette entries, matching ids, and axe.
- 55 mutation checks.
  - 17 survivors on the first run. Ten got new tests, and three equivalent checks were simplified away.
  - Four stayed as defence in depth: conversation scope on the truncate subquery and on the version-group update, `versionOf ?? id`, and an early `break`.
- `pnpm app:audit -- --no-workers-ai` passed with 176 checks. New checks in real Chrome:
  - Regenerate gives 2 of 2;
  - "Another model…" adds a third version from that model;
  - a switched version survives a reload;
  - an edit asks, then replaces two later messages (and that also survives a reload);
  - Alt+R, Alt+[ and Alt+E work;
  - usage records `fake-model` regenerations and the edit;
  - axe passes on the dialog, the edit box and versions.
- **Bundle:** entry 134.9 of 136 kB, shell 81.8 of 82 kB.

### Next Up
- **S47: Release v0.2.0 (#110).**

---

## Entry #059 — S47: Release v0.2.0 & Site Refresh (#110)
**Date:** 2026-12-17 | **Slice(s):** `S47` | **Wave:** Wave 8 | **Status:** Completed

### What Was Built
- **The tour shows what Waves 6 to 8 added.** `pnpm docs:screenshots` now keeps 18 screens, up from 13. The new ones:
  - **Rich replies:** headings, a task list, a scrolling table and highlighted code with Copy.
  - **Code, diagrams and maths:** a diff with line numbers, a Mermaid flowchart drawn in place, KaTeX maths and a Warning callout, in one view.
  - **Conversation library:** a search with its highlighted snippet.
  - **Edit, regenerate and compare:** a reply with "1 of 2" versions.
  - **Attachments:** an image and a file sent together.

  The README tour and the site's gallery and tour pages follow from the same index.
- **A new demo clip: a reply with code, read aloud.** The audit records Jarvis reading the showcase reply (14 s). The transcript on the site is what the speech stand-in actually received in that run, so it can't drift from the app:
  > "There's a table on screen with two rows comparing typed and Notes on the language… Three snippets are on screen. There's a flowchart on screen. … The area of a circle is pi r squared, and a coffee costs $3 or $4. I've put the formula on screen. Warning. Back up your data first."
- **`pnpm docs:screenshots -- --no-workers-ai`.** Arguments after `--` go to the audit. When the account's Workers AI allowance is spent, the run skips the server voice round trips and keeps the earlier hands-free and wake-word screenshots and the barge-in and wake-word clips. Clips recorded again replace their entries in place.
- **Diagrams a little wider than the column are shrunk to fit (BUG-039).** The new tour screen showed the four-box showcase flowchart scrolling sideways on a 1280 px desktop. A diagram is now scaled to its column when that shrinks it by at most 25%; wider ones keep their size and scroll, as before, so text stays readable. It's measured again on resize.
- **The latency page keeps its stand-in label.** No usage export from the live app was available, so the snapshot is again the audit's own turns, labelled as such.
- **v0.2.0:** `package.json` moves to `0.2.0`, and `CHANGELOG.md` gains the 0.2.0 section (12 features and 5 maintenance entries), which the site's release and changelog pages read. The README status links the release notes and lists the new shortcuts. This is the release PR (`chore(release)`). After it merges, production is deployed with migrations 0019 to 0021, audited live, tagged `v0.2.0`, and a GitHub Release is published with hand-written notes.

### Key Decisions & Trade-offs
- **The clip's speech runs at 600 ms a sentence**, not the audit's usual 20 ms, so the highlight can be followed. The checks around it wait up to 30 s instead of 15 s.
- **Shrink to fit only up to 25%.** Mermaid's natural size keeps labels at the reply's text size. Below three quarters of that, labels get too small to read, so sideways scrolling is still the better choice for big diagrams.
- **Skipped screenshots are kept only when asked for.** Without `--no-workers-ai`, a missing screenshot still fails the run, so a broken flow can't hide behind an old picture.

### Gotchas / Friction
- **The first run failed on Workers AI (HTTP 502)**, the account's daily allowance again (RISK-22). That led to the pass-through flag above.
- **`scrollIntoView` scrolled the whole window** for the first drawn-reply screenshot, cutting off the header and leaving a blank strip. The audit now scrolls only the conversation's own scroll box.

### Verification
- Gate green, 1474 tests (+3): the fit rule (shrinks a little, never a narrow or much wider diagram, NaN widths ignored), the fitted diagram marked in the page, and the demo index merge.
- `pnpm docs:screenshots -- --no-workers-ai` ran the full app audit (passed, 178 checks), including the new check that the showcase flowchart fits with no sideways scroll. All 18 screens and the new clip were reviewed by eye.
- **Bundle:** entry 134.9 of 136 kB, shell 81.9 of 82 kB.

### Next Up
- Merge, deploy, live audit, tag `v0.2.0` and publish the Release.
- Then the **Wave 8 close-out** with the Stage 9 gate and retrospective.

---

## Entry #060 — Wave 8 Close-Out: v0.2.0 Released, Verified and Retrospective
**Date:** 2026-12-17 | **Slice(s):** Wave 8 close-out (S44–S47) | **Wave:** Wave 8 | **Status:** Completed

### What Was Built
- **Production runs v0.2.0.** `pnpm run deploy` applied migrations 0019 (attachments), 0020 (library) and 0021 (versions) to the remote D1, deployed `main`, and the smoke test passed ("LIVE and healthy").
- **The live audit passed** against https://jarvis.tomtarpeydev.workers.dev with the seeded account (`--seeded`): 49 checks, axe on every screen, and no console or page errors.
- **Live checks:**
  - health answers 200 with the database connected;
  - conversations, export and the version switch need a session (401);
  - public sign-up still answers 403.
- **`v0.2.0` is tagged** on the release commit and published as a GitHub Release with hand-written notes, under the owner's account. The site's release and changelog pages read it from `CHANGELOG.md`.
- Every throwaway account was deleted (7 rows), and a count afterwards found none left. Production has one user, the owner.

### Stage 9 exit gate (Release v0.2.0)
- [x] **Attachments:** images and text files sent only to models that can see them, stored in D1 for their owner only, with type, size and rate checks and the file fenced as untrusted (S44).
- [x] **Conversation library:** pinned and recent groups, search across every message with highlighted snippets that jump to the message, Markdown and JSON export, and automatic titles that never overwrite a user's own (S45).
- [x] **Message actions:** edit a sent message, regenerate any reply and keep its versions, regenerate with another model or assistant, and switch versions, with the choice kept on reload and on Worker and browser-direct turns alike (S46).
- [x] **`v0.2.0` tagged, released, deployed and on the site:** the tour shows the new screens, a demo clip has a reply with code read aloud, the changelog and the release page are generated, and production passed the live audit (S47).

### Retrospective
- **What went well:**
  - Loading new UI on demand from the first commit, the change agreed for this wave, held the shell at 81.9 of 82 kB through three feature slices. The one budget raise (80 to 82 kB, S44) paid for the attach button and paste and drop wiring, which have to be on the first screen.
  - Keeping versions as inactive rows in `messages` (S46) meant history, search and export needed no changes. They already read only active rows.
  - Mutation checks stayed cheap and kept finding real gaps: 118 mutants across the wave (S44 23, S45 40, S46 55). Every survivor got a test, was simplified away as equivalent, or was kept on purpose as defence in depth and written down.
  - The tour refresh found a real visual bug (BUG-039, a small diagram scrolling sideways on desktop). Taking screenshots inside the audit keeps doing its job.
- **What hurt:**
  - A race in S46 (BUG-038) showed up only when tests ran in a particular order. A refresh that copies state from the last render is a trap when streaming updates are still landing.
  - The Workers AI allowance ran out again during S47 (RISK-22), so `docs:screenshots` needed a way to skip those flows and keep earlier pictures.
  - Playwright matches names by substring, so "Conversation" also found "Conversation history". Exact names are now the rule for new audit locators.
- **If there is a Wave 9:**
  - The shell has 0.1 kB to spare. Before anything else goes on the first screen, move more of it (the settings tab bodies, the voice orb) behind `lazy()`.
  - Move library search to FTS5 when a history reaches tens of thousands of messages (RISK-26), and attachment bytes to R2 if D1 nears its limit (RISK-25, ADR 0009).
  - Let an edit keep the original message's attachments.

### Decisions waiting on the owner
- **Listen with real speakers and a microphone:** Groq voices, the Brief style, "keep going", "read the code", and then edit and regenerate by voice and keyboard. The automated checks used a recording stand-in for speech.
- **Real latency numbers:** export usage from Settings → Usage after some real use and run `pnpm site:latency -- <file.csv>`. The latency page still shows the audit's stand-in data, labelled as such.
- Unchanged from before:
  - Workers AI's free allowance, and Workers Paid (RISK-22);
  - the board's visibility;
  - a backup of the vault key;
  - an optional `BRAVE_SEARCH_KEY`;
  - the wake-word models' CC BY-NC-SA licence, which rules out commercial use as they stand.

### Next Up
- The post-v0.1.0 plan (Waves 6 to 8) is complete. New work starts from the owner's next ideas, added through `scripts/github/roadmap_data.py`.

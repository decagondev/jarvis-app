# Engineering Methodology & Workflow

## 1. Vertical Slice Delivery
Every ticket (`S01`–`S35`) is a **vertical slice**: a thin, complete cut through D1, the Hono API, the React UI and tests that delivers something a user (or the owner) can verify. Horizontal-only tickets ("build all adapters", "build all tables") are not allowed outside Wave 0.

## 2. Waves & Stages
- Work flows one **wave** at a time. A wave is complete only when every slice in it is merged to `main`, deployed to Cloudflare and verified end to end on the live URL.
- Waves roll up into **stages** with exit gates (see `PRODUCT_ROADMAP.md`). A stage ends with a devlog retrospective entry.
- **WIP limit: 1–2 slices** in `In Progress` on the board.

## 3. The Slice Loop (the development loop we repeat for every ticket)

```text
 ┌─► 1 PULL ─► 2 BRANCH ─► 3 PLAN ─► 4 BUILD (test-first) ─► 5 VERIFY ─► 6 DOCUMENT ─► 7 PR ─► 8 MERGE ─► 9 CLOSE ─┐
 └──────────────────────────────────────────── 10 NEXT (or wave close-out) ◄────────────────────────────────────────┘
```

All commands are run from **PowerShell** in the repo root using the owner's own `git` identity and authenticated `gh`.

| Step | What to do | Command(s) |
| :--- | :--- | :--- |
| **1 Pull** | Take the lowest-numbered `Todo` slice in the current wave whose dependencies are done. Move it to `In Progress` and assign it (the parent epic moves too). | `python scripts/github/ticket.py status`<br>`gh issue list --label "wave:1" --state open`<br>`python scripts/github/ticket.py start <issue#>` |
| **2 Branch** | Branch from an up-to-date `main`. | `git switch main; git pull --ff-only; git switch -c slice/s09-streaming-chat` |
| **3 Plan** | Re-read the issue's user story and acceptance criteria. Write the test list first (one test per criterion, plus edge cases and a mutation check for any guard). Note risks from `BUGS_AND_MITIGATIONS.md`. | `gh issue view <issue#>` |
| **4 Build** | Red → green → refactor, inside → out: port/pure logic → adapter (contract tests) → service → route → UI. Commit small, conventional commits. | `pnpm test:watch` |
| **5 Verify** | Run the gate. For UI, look at it in a real browser (axe, keyboard, 360 px). For voice, try it with a real mic and speakers. For security guards, delete the guard and confirm the test fails, then restore. | `pnpm eval:gate`<br>`pnpm dev` |
| **6 Document** | Add a devlog entry. Log any bug found (with root cause and fix) and any new risk in the register. Add an ADR if an architectural decision was made. | edit `docs/DEVLOG.md`, `docs/BUGS_AND_MITIGATIONS.md`, `docs/adr/` |
| **7 PR** | Push and open a PR that closes the issue. Hand-written title and body, **no attribution lines**. | `git push -u origin HEAD`<br>`gh pr create --title "feat(chat): ... (#<issue#>)" --body-file .github/pull_request_template.md` (then edit) |
| **8 Merge** | Wait for CI to go green; squash-merge; delete the branch. | `gh pr checks --watch`<br>`gh pr merge --squash --delete-branch` |
| **9 Close** | Tick the acceptance boxes, close the issue, set `Done`, and auto-close the epic when its last slice lands. | `python scripts/github/ticket.py done <issue#>` |
| **10 Next** | Back to step 1. If that was the last slice in the wave, run the **wave close-out**. | — |

### Wave close-out
1. `pnpm deploy` and `pnpm smoke -- --url https://<live-url>`.
2. Walk the stage exit gate on the live app; record results.
3. Devlog retrospective entry: what shipped, what hurt, what we change next wave.
4. `pnpm site:snapshot` (plan status from the board, test numbers from a full run), commit `site/data/`, then publish the site with `pnpm site:deploy -- --owner-approved`.
5. Re-groom the next wave: split anything bigger than `L`, update `roadmap_data.py`, regenerate, re-run `bootstrap-github.py` (idempotent).

### Bugs found mid-slice
- Small and inside the slice: fix it in the slice, log it in the register as `BUG-NNN`.
- Outside the slice or P0/P1: file it with the **Bug Report** template, add it to the board, and work it next (P0 stops feature work).
- Branch `fix/bug-012-sse-abort`, commit `fix(chat): ...`, PR `Closes #<bug issue>`.

## 4. Branching & Commit Convention
- **Trunk-based:** `main` is always deployable. Short-lived branches only.
- **Branch names:** `slice/s07-provider-registry`, `fix/bug-004-tts-gap`, `chore/ci-cache`, `docs/devlog-wave-1`.
- **Conventional Commits:**
  - `feat(chat): stream SSE events from the OpenAI-compatible adapter (#14)`
  - `fix(voice): stop the TTS queue on barge-in`
  - `docs(devlog): close out Wave 1`
  - `refactor(providers): move base URLs into presets`
  - `test(speech): add the TTS contract suite`
  - `chore(github): plan epic E12`
- **No attribution, ever.** No `Co-Authored-By:` trailers, no "Generated with" lines, no tool or AI named as an author in commits, PRs, issues or comments. Commit and push as the owner's configured git user; open PRs and manage issues with the owner's own `gh` login.

## 5. Definition of Ready (DoR)
Before a slice is pulled:
- [ ] Linked to its parent epic (native sub-issue) and wave milestone.
- [ ] Clear user story and testable acceptance criteria.
- [ ] Dependencies (see the critical path in the roadmap) are `Done`.
- [ ] Sized `S` (< 0.5 day), `M` (0.5–1.5 days) or `L` (2–3 days). Bigger than `L` → split it first.

## 6. Definition of Done (DoD)
- [ ] Merged to `main` via PR with green CI (`pnpm eval:gate`).
- [ ] D1 migration generated and applied locally (`pnpm db:generate`, `pnpm db:migrate:local`) if the schema changed.
- [ ] Tests at the right layers; adapters pass their shared contract suite; security guards are mutation-checked.
- [ ] UI checked in a real browser (axe + keyboard + narrow width); voice checked with a real mic and speakers.
- [ ] `docs/DEVLOG.md` entry added; bugs and new risks logged in `docs/BUGS_AND_MITIGATIONS.md`; ADR added if a decision was made.
- [ ] Commits and PR contain no attribution lines.

## 7. Design Rules (SOLID & modularity checklist for review)
- Routes are thin: validate → call service → map result. No vendor calls in routes.
- Services depend on ports only; adapters are injected through the per-request container.
- New provider/engine/tool = new adapter + registry entry. If you had to edit a `switch` on `kind`, refactor.
- Every adapter runs the shared contract suite for its port.
- Pure logic (chunking, parsing, reducers, cost maths) lives in `src/shared/` with no I/O.
- Never instantiate DB, auth, vault or adapters at module scope in the Worker.
- Never return or log a decrypted key. Never trust a client-supplied base URL on the server without the SSRF guard.

## 8. Living Documents
| Document | Updated when |
| :--- | :--- |
| `docs/DEVLOG.md` | Every slice and every wave close-out |
| `docs/BUGS_AND_MITIGATIONS.md` | Every bug found, every new risk, every mitigation landed |
| `docs/PRODUCT_ROADMAP.md` (+ `roadmap_data.py`) | Wave re-grooming, scope change |
| `docs/ARCHITECTURE.md` | A module, port or data-model change |
| `docs/adr/` | Any decision that is costly to reverse |
| `docs/KNOWN_GAPS.md` | Something is deliberately deferred |

# Jarvis — working agreement

## Process (follow every time)
- Work comes from the `Jarvis delivery` GitHub project board. Follow the slice loop in `docs/METHODOLOGY.md`: pull the next `Todo` slice (`python scripts/github/ticket.py start <n>`), branch `slice/sNN-name`, test-first build, `pnpm eval:gate`, update `docs/DEVLOG.md` and `docs/BUGS_AND_MITIGATIONS.md`, PR with `Closes #<n>`, squash-merge after green CI, `python scripts/github/ticket.py done <n>`.
- WIP limit is 2. Finish a wave (merged, deployed, verified live) before starting the next.
- Use PowerShell with the owner's own `git` identity and `gh` login.

## No attributions
- No `Co-Authored-By:` trailers, no "Generated with" lines, no AI or tool named as author in commits, PRs, issues, comments or files. Hand-write commit messages and PR bodies.

## Architecture rules
- Ports in `src/shared/ports`, adapters in `src/worker/adapters` / `src/client/voice/engines`, wired through registries and the per-request container. Services never import adapters.
- New provider/engine/tool = adapter + registry entry + shared contract suite passing.
- Never create DB, auth, vault or adapters at module scope in the Worker. Never return or log decrypted keys. Server-side base URLs go through the SSRF guard.

## Plan changes
- Edit `scripts/github/roadmap_data.py`, run `python scripts/github/roadmap_data.py`, then `python scripts/github/bootstrap-github.py` (idempotent).

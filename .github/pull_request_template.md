## Summary
Closes #<!-- slice or bug issue number -->

- What changed and why?

## Verification Checklist
- [ ] `pnpm eval:gate` passes (typecheck, tests, build)
- [ ] If schema changed: `pnpm db:generate` run and applied with `pnpm db:migrate:local`
- [ ] New adapters pass their shared port contract suite
- [ ] Security guards (auth, ownership, SSRF, secret masking) mutation-checked
- [ ] UI checked in a real browser (axe, keyboard, 360 px); voice checked with a real mic and speakers
- [ ] `docs/DEVLOG.md` updated
- [ ] `docs/BUGS_AND_MITIGATIONS.md` updated (bugs found, risks mitigated)
- [ ] No attribution lines in commits or this PR

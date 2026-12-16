# Release checklist

How a Jarvis version is cut (S29). Every step uses the owner's own `git` and `gh`. Nothing is published with attribution lines.

## Before

- [ ] Every slice for the release is merged, with CI green on `main`.
- [ ] `corepack pnpm eval:gate` passes locally on a clean `main`.
- [ ] `corepack pnpm app:audit` passes (real Chrome, local Worker).
- [ ] `docs/DEVLOG.md`, `docs/BUGS_AND_MITIGATIONS.md` and `docs/KNOWN_GAPS.md` are current. No bug is left `Open` without a plan.
- [ ] If any screen changed, run `corepack pnpm docs:screenshots` to refresh `docs/screenshots/` and the README tour.

## Prepare (a release PR)

1. Branch `release/vX.Y.Z` from `main`.
2. Run `corepack pnpm changelog -- --version X.Y.Z` to write `CHANGELOG.md` from the conventional commits since the last tag.
3. Bump `version` in `package.json`.
4. Add a devlog entry for the release.
5. Open a PR titled `chore(release): vX.Y.Z`, and squash-merge it after green CI. Release commits are left out of the next changelog.

## Ship

1. Run `corepack pnpm run deploy` from the updated `main`. It applies remote D1 migrations, builds, deploys and runs the smoke test against production.
2. Run the live check: `corepack pnpm app:audit -- --url https://jarvis.tomtarpeydev.workers.dev`. Then delete the throwaway account it prints:
   `npx wrangler d1 execute jarvis-db --remote --command "DELETE FROM user WHERE email LIKE '%@example.invalid'"`
3. Tag the merge commit and push the tag:
   `git tag -a vX.Y.Z -m "Jarvis vX.Y.Z"` then `git push origin vX.Y.Z`.
4. Create the GitHub Release with hand-written notes (highlights, upgrade notes, links to the changelog and the devlog site):
   `gh release create vX.Y.Z --title "Jarvis vX.Y.Z" --notes-file <notes.md>`
5. Publish the site with the owner's approval: `corepack pnpm site:snapshot`, then `corepack pnpm site:deploy -- --owner-approved`.

## After

- [ ] Open the live app and sign in. Talk to it with a real microphone and speakers; this check is manual.
- [ ] Check the Release page and the site's changelog page.
- [ ] If anything is wrong, roll forward with a fix. Don't roll back past a vault key rotation (see [DEPLOYMENT.md](DEPLOYMENT.md#rollback)).

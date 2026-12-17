# Deployment

Jarvis is one Cloudflare Worker (`jarvis`) serving the SPA and the API, with one D1 database (`jarvis-db`).

**Live:** https://jarvis.tomtarpeydev.workers.dev

## Deploy

```powershell
corepack pnpm exec wrangler login        # once per machine (or set CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID)
corepack pnpm run deploy                 # resolve/create D1 → build → remote migrations → deploy → smoke test
corepack pnpm run deploy -- --dry-run    # build and show what would be deployed; no migrations, no smoke test
```

`pnpm deploy` (`scripts/deploy/deploy.mjs`):

1. If `wrangler.jsonc` still has the placeholder database id, finds `jarvis-db` on the account (creating it on the first deploy) and writes its id into `wrangler.jsonc`. Commit that change; the id is not a secret.
2. Builds (typecheck + Vite). A failing build stops before anything changes remotely.
3. Applies pending D1 migrations to the remote database. A failing migration stops before the Worker is deployed, so new code never runs against an old schema.
4. Runs `wrangler deploy` and smoke-tests the deployed URL; the command fails if `/api/health` is not `ok` + `connected`.

Use `pnpm run deploy` (not `pnpm deploy`, which is pnpm's own workspace command).

## Smoke test

```powershell
corepack pnpm smoke                                                # local dev server (http://localhost:5173)
corepack pnpm smoke -- --url https://jarvis.tomtarpeydev.workers.dev   # the live deployment
```

Retries network errors for ~10 s (a fresh deploy can take a moment), then fails with the reason.

## Real-browser app check

```powershell
corepack pnpm app:audit                                               # local: migrations, dev server (workerd + local D1), Chrome
corepack pnpm app:audit -- --url https://jarvis.tomtarpeydev.workers.dev --seeded   # production (sign-up closed)
corepack pnpm app:audit -- --no-workers-ai                            # local, without spending the Workers AI allowance
```

Signs up a throwaway `@example.invalid` account and walks the app at 1280 px (light) and 360 px (dark) with axe. Run it before merging any UI slice.

- **Production has public sign-up closed** (`SIGNUP_OPEN=false`), so audit it with `--seeded`. That creates the throwaway account straight in D1 (`scripts/app/seed-account.mjs`, which only accepts `@example.invalid` addresses and hashes the password with Better Auth's own function) and signs in to it.
- Afterwards delete every throwaway account: `npx wrangler d1 execute jarvis-db --remote --command "DELETE FROM user WHERE email LIKE '%@example.invalid'"`.
- `--no-workers-ai` skips the voice round trips that call Workers AI and reports them as skipped (RISK-22). Wave close-outs run the full local audit.

## Secrets

Secrets are set with `wrangler secret put <NAME>` (production) and in `.dev.vars` (local; copy `.dev.vars.example`). Never commit real values. `BETTER_AUTH_URL` and `SIGNUP_OPEN` are plain variables in `wrangler.jsonc` `vars` (`.dev.vars` overrides them locally).

| Secret | Needed from | Purpose |
| :--- | :--- | :--- |
| `BETTER_AUTH_SECRET` | S04 | Signs session cookies (32+ random bytes) |
| `BETTER_AUTH_URL` | S04 | Public origin of the app, e.g. `https://jarvis.tomtarpeydev.workers.dev` |
| `VAULT_KEY` | S06 | AES-256-GCM key for provider API keys (32 random bytes, base64). Keep a copy in a password manager: losing it means users re-enter their keys (ADR-0003) |
| `VAULT_KEY_VERSION` | S27, optional | The version number of `VAULT_KEY` (default `1`). `pnpm vault:rotate` sets it |
| `VAULT_KEY_NEXT`, `VAULT_KEY_NEXT_VERSION`, `VAULT_ROTATE_TOKEN` | S27, only during a rotation | Set and removed by `pnpm vault:rotate`. Never set them by hand unless finishing a stopped rotation (below) |
| `SIGNUP_OPEN` | S04 | `true`/`false`; whether public sign-up is open |
| `BRAVE_SEARCH_KEY` | S25, optional | A Brave Search API key. Set it to offer the web search tool; without it the tool is left out of every turn. It stays in the Worker and is never returned or logged |

Generate a random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## Rotating the vault key

`corepack pnpm vault:rotate -- --url https://jarvis.tomtarpeydev.workers.dev [--save-key <path>]` replaces `VAULT_KEY` with a fresh random key without anyone re-entering their API keys (S27, [RISK-03](BUGS_AND_MITIGATIONS.md#risk-03)):

1. It sets a one-off `VAULT_ROTATE_TOKEN`, which opens `/api/admin/vault` for this run only. Without the token those routes are a plain 404.
2. It adds the new key as `VAULT_KEY_NEXT` at the next version. From then on the new key seals, and both keys open.
3. It re-seals every connection's API key and extra headers with the new key, 50 at a time, until none use the old one.
4. In one `wrangler secret bulk` call, it makes the new key `VAULT_KEY` at the new version and removes `VAULT_KEY_NEXT`.
5. It removes the token.

Secrets go to wrangler on stdin and are never printed. Nobody keeps a copy of the new key unless `--save-key` writes it to a new file. Put that copy in a password manager and delete the file.

**If it stops part way,** the Worker still holds both keys, so everything keeps working. Running it again refuses while `VAULT_KEY_NEXT` is set. To finish by hand:
- if step 3 completed, set `VAULT_KEY` and `VAULT_KEY_VERSION` to the values of `VAULT_KEY_NEXT` and `VAULT_KEY_NEXT_VERSION`;
- otherwise, delete `VAULT_KEY_NEXT` and `VAULT_KEY_NEXT_VERSION` only if no secret was re-sealed yet (`GET /api/admin/vault` with the token shows the counts per version).

Then delete `VAULT_ROTATE_TOKEN`.

## Rate limits

Each signed-in user gets fixed one-minute windows (S27, [RISK-13](BUGS_AND_MITIGATIONS.md#risk-13)):

| Bucket | Limit |
| :--- | :--- |
| chat (Worker and browser-direct turns) | 30 a minute |
| speech-to-text | 30 a minute |
| text-to-speech (one call per spoken sentence) | 240 a minute |
| web tools | 60 a minute |

Over the limit, the route answers `429` with `Retry-After`, and the page says how long to wait. The limits live in `src/shared/limits/rate.ts`. Counts are kept in D1 (`rate_limits`), and a user's older windows are pruned as new ones start.

## Rollback

`corepack pnpm exec wrangler rollback` restores the previous Worker version. D1 migrations are forward-only: write a new migration to undo a schema change.

**Never roll back past a vault rotation.** A Worker version carries the secrets it was deployed with, so an older version has the old `VAULT_KEY` and can't open secrets re-sealed since. Roll forward instead.

## Project site

The project site is a separate static-assets Worker, `jarvis-site`, published only with the owner's approval (`pnpm site:deploy -- --owner-approved`, or CI when `SITE_DEPLOY_ENABLED` is `true`). See [SITE.md](SITE.md#publishing-owner-gated).

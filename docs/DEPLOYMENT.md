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
corepack pnpm app:audit -- --url https://jarvis.tomtarpeydev.workers.dev --shots .\shots   # a deployment
```

Signs up a throwaway `@example.invalid` account and walks the app at 1280 px (light) and 360 px (dark) with axe. Against a deployment, delete the account it prints from the remote D1 afterwards. Run it before merging any UI slice.

## Secrets

Secrets are set with `wrangler secret put <NAME>` (production) and in `.dev.vars` (local; copy `.dev.vars.example`). Never commit real values. `BETTER_AUTH_URL` and `SIGNUP_OPEN` are plain variables in `wrangler.jsonc` `vars` (`.dev.vars` overrides them locally).

| Secret | Needed from | Purpose |
| :--- | :--- | :--- |
| `BETTER_AUTH_SECRET` | S04 | Signs session cookies (32+ random bytes) |
| `BETTER_AUTH_URL` | S04 | Public origin of the app, e.g. `https://jarvis.tomtarpeydev.workers.dev` |
| `VAULT_KEY` | S06 | AES-256-GCM key for provider API keys (32 random bytes, base64). Keep a copy in a password manager: losing it means users re-enter their keys (ADR-0003) |
| `SIGNUP_OPEN` | S04 | `true`/`false`; whether public sign-up is open |
| `BRAVE_SEARCH_KEY` | S25, optional | A Brave Search API key. Set it to offer the web search tool; without it the tool is left out of every turn. It stays in the Worker and is never returned or logged |

Generate a random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## Rollback

`corepack pnpm exec wrangler rollback` restores the previous Worker version. D1 migrations are forward-only: write a new migration to undo a schema change.

## Project site

The project site is a separate static-assets Worker, `jarvis-site`, published only with the owner's approval (`pnpm site:deploy -- --owner-approved`, or CI when `SITE_DEPLOY_ENABLED` is `true`). See [SITE.md](SITE.md#publishing-owner-gated).

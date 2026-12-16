# The Project Site

The project site presents this repository's own docs: the roadmap, the architecture, the process, deployment notes, known gaps and every decision record. It also turns the devlog into one page per entry (with an Atom feed) and the bugs and mitigations register into filterable tables. It is generated from the files, so it cannot drift from them (ADR-0006).

## Commands

| Command | What it does |
| :--- | :--- |
| `pnpm site:build` | Builds the site into `site-dist/` (git-ignored). |
| `pnpm site:dev` | Builds, serves on <http://localhost:4321> and rebuilds when `docs/`, `site/`, `scripts/site/` or the design tokens change. |
| `pnpm site:audit` | Real-browser check with the installed Chrome or Edge (playwright-core): axe on every page in both themes at 1280 px and 360 px, including colour contrast; no horizontal overflow; theme toggle, search and the 404 page. `-- --shots <dir>` saves a screenshot of every page for a human look. Not part of CI (it needs a browser); run it before merging site changes. |
| `pnpm site:snapshot` | Refreshes `site/data/plan.json` (the plan joined with each slice's issue and its board status, read with your `gh` login) and `site/data/quality.json` (a full Vitest run grouped by layer and contract suite). Commit both. Run at each wave close-out; a test fails if the plan changes without a fresh snapshot. |
| `pnpm site:diagrams` | Renders every ```` ```mermaid ```` block in `docs/` to light and dark SVGs in `site/diagrams/` with the installed Chrome or Edge, and deletes unused ones. Run it after editing a diagram and commit the SVGs; the build refuses to run with a missing one. |
| `pnpm site:deploy -- --owner-approved` | Builds and publishes the site; refuses without the flag. See Publishing below. |
| `pnpm eval:gate` | Includes the site build; the site tests run with the rest of Vitest. |

## How it works

| Piece | File | Role |
| :--- | :--- | :--- |
| Build | `scripts/site/build.mjs` | Collects pages, renders each into the layout, copies assets, writes `search-index.json`. The footer date is the last commit's date, so the same commit always builds the same site. |
| Pages | `scripts/site/pages.mjs`, `home.mjs` | Page definitions: home, roadmap, architecture, process, deployment, known gaps, decisions index and one page per ADR, plus a 404. |
| Status pages | `scripts/site/status.mjs`, `snapshot.mjs` | Plan (stages with exit gates and progress, a page per wave with every slice, its status and issue), Quality (tests by layer, contract suites per adapter, the gate, the audits) and Providers (the roadmap's capability matrix, each capability marked shipped or planned by the slice that delivers it). The matrix is kept in step with `src/shared/providers/presets.ts` by `matrix.test.ts`. |
| Markdown | `scripts/site/markdown.mjs` | `marked` with renderers for GitHub-style heading ids, keyboard-reachable code and table regions, and static checklists. |
| Links | `scripts/site/links.mjs` | Maps relative links in the docs (`ARCHITECTURE.md#x`, `adr/0003-….md`) to site URLs; anything without a page renders as plain text. New ADRs are picked up from disk. |
| Layout | `scripts/site/layout.mjs` | Skip link, header navigation, search dialog, theme toggle and footer with the snapshot date and version. |
| Styles | `site/assets/site.css` | Site styles that use only the app's `--jv-*` tokens; the build prepends `src/client/styles/tokens.css`. |
| Scripts | `site/assets/site.js`, `search.js` | Theme toggle (follows the OS until the reader chooses, then remembers) and search (`/` or Ctrl+K). |
| Audit | `scripts/site/audit.mjs` | The real-browser check above, run under the production headers. |
| Headers and publish | `scripts/site/headers.mjs`, `deploy.mjs`, `wrangler.site.jsonc`, `.github/workflows/site.yml` | Security headers and the owner-gated deploy (see Publishing). |
| Devlog and bugs | `scripts/site/devlog.mjs` | Parses `docs/DEVLOG.md` (one page per entry, an index with a "Where it is now" card, the Atom feed at `/devlog/feed.xml`) and `docs/BUGS_AND_MITIGATIONS.md` (bug and risk tables with row anchors such as `/bugs/#bug-007`). Progress comes from the devlog itself: a slice is done when a `Completed` entry names it, and the current stage comes from the roadmap's stage table. |
| Filters | `site/assets/filters.js` | Severity, status and area filters for the register tables. The forms are `hidden` in the HTML and shown by the script, so without JavaScript the tables are simply complete. A deep link to a filtered-out row reveals it. |
| Data | `site/data/links.json` | Addresses: the site itself (for the feed's absolute links), the live app and the repository. |

## Rules the tests enforce (`scripts/site/site.test.mjs`)

- Every internal link, image and script resolves, including `#anchors`; nothing links to a `.md` file.
- Every page has `lang`, a title, a viewport, a skip link, header navigation, a `main` landmark and exactly one `h1`, and passes axe (WCAG 2.1 A/AA and best practice).
- `site.css` contains no literal colours and references only tokens that exist, so the token contrast test (`src/client/styles/tokens.test.ts`, WCAG AA in both themes) covers the whole site.
- The build is deterministic; the 404 page stays out of search and navigation; the dev server refuses path traversal.

## The devlog format (the build fails if it is broken)

Each entry starts with `## Entry #NNN — Title`, where a slice entry's title is `SNN: Title (#issue)`. The next line must be:

```md
**Date:** YYYY-MM-DD | **Slice(s):** `SNN` | **Wave:** Wave N | **Status:** Completed
```

Every entry needs a `### What Was Built` section, and entries are numbered 1, 2, 3… with no gaps. A malformed entry stops the build with a message naming the entry and line.

## Adding a page

1. Write or update the markdown in `docs/`.
2. Add it to `ENGINEERING_DOCS` in `scripts/site/pages.mjs` (or write a page module), and map its file name in `DEFAULT_LINKS` in `links.mjs` so links from other docs reach it.
3. Run `pnpm site:dev` to look at it, then `pnpm eval:gate`.

## Publishing (owner-gated)

The site is a static-assets-only Worker, `jarvis-site` (`wrangler.site.jsonc`), serving `site-dist/` with `404.html` for unknown paths. Its address is kept in `site/data/links.json` (`site`) and linked from the README: <https://jarvis-site.tomtarpeydev.workers.dev> once published. A custom domain is the owner's call.

Nothing is published until the owner says so:

- **By hand:** `pnpm site:deploy -- --owner-approved` builds and deploys. Without the flag it exits with code 2 before building anything.
- **From CI:** `.github/workflows/site.yml` runs after the CI workflow succeeds on a push to `main`, and deploys only when the repository variable `SITE_DEPLOY_ENABLED` is `true`. It needs the secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit) and `CLOUDFLARE_ACCOUNT_ID`.

To switch CI publishing on: `gh variable set SITE_DEPLOY_ENABLED --body true` and `gh secret set CLOUDFLARE_API_TOKEN`, `gh secret set CLOUDFLARE_ACCOUNT_ID`. To switch it off again: `gh variable delete SITE_DEPLOY_ENABLED`.

### Security headers

The build writes `site-dist/_headers` (`scripts/site/headers.mjs`), which Cloudflare applies to every response:

- A strict Content-Security-Policy: same-origin only, `style-src 'self'` with no inline styles (table alignment is a class), one inline script (the theme boot, allowed by its SHA-256 hash), and no framing, plugins or form posts.
- `nosniff`, `X-Frame-Options: DENY`, a referrer policy and a permissions policy that turns off camera, microphone and location.
- Short caching for pages, an hour for assets, five minutes for the search index.

`pnpm site:dev` and `pnpm site:audit` serve the same headers, so a policy that would break a page shows up as a console error in the audit before it ships. Tests assert that no page has an inline script other than the hashed one, an inline style, an inline event handler or a third-party script.

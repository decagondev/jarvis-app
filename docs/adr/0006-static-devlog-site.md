# ADR-0006: A Dependency-Light Static Site Generated from the Repository

- **Status:** Accepted
- **Date:** 2026-12-16

## Context
The project is built in the open. The devlog, the bugs and mitigations register, the roadmap, the architecture and the decision records all live as markdown in the repository. A public site should present them without becoming a second copy that drifts. A site framework (Astro, Next, VitePress) would bring a large dependency tree, its own upgrade cadence and build plugins, for a site that is a few dozen pages of rendered markdown.

## Decision
- A small Node generator in `scripts/site/` reads the repository's own files and writes plain HTML, CSS and JavaScript to `site-dist/`. Its only dependency is `marked` (markdown to HTML); everything else is Node built-ins.
- The site imports the app's design tokens (`src/client/styles/tokens.css`) at build time, and its own stylesheet may use only those tokens. One palette, one contrast test.
- Pages are rendered with GitHub-compatible heading ids, so anchors written in the docs work on the site. Links to docs that have no page render as plain text, so the site never has a dead link.
- Search is a JSON index built at the same time and a tiny client-side matcher, with no search service.
- The build runs inside `pnpm eval:gate`, so CI builds the site on every pull request. Tests crawl the output for dead links and anchors, run axe on every page and check the theme and search scripts.
- The generator is modelled on the Superboard project's site, so the two projects share a proven design.

## Consequences
- **Positive:** The site cannot drift from the docs, builds in well under a second, and has almost nothing to upgrade. Contrast and accessibility are tested, not assumed.
- **Negative:** Features a framework gives for free (image pipelines, MDX, incremental builds) must be written by hand if ever needed. Markdown in the docs is trusted and may contain raw HTML; that is acceptable because only the repository's own files are rendered.

# Testing Strategy

How Jarvis proves it works. Every layer below runs on every change, through one command (`pnpm eval:gate`), locally and in CI; the real-browser audits run before merging UI work and at each wave close-out. Each layer is listed with what it can see, what it cannot, and the bugs from the [bugs and mitigations register](BUGS_AND_MITIGATIONS.md) that it caught. Current numbers are on the site's Quality page.

## The rule behind it all

**Security-relevant checks are mutation-checked.** When a test guards something that matters (ownership, the SSRF guard, the vault's binding, the transport refusal), the guard is removed or broken on purpose and the test must fail; then the code is restored. A test that still passes without the guard is not a test of it. The slice's devlog entry records each mutation and its result.

## Layers

### 1. Static checks: lint, format, types

Biome and TypeScript (`tsc -p` for the app, the Worker and the tests) run first in the gate. They catch configuration drift and type errors before any test starts.

- **Caught:** [BUG-001](BUGS_AND_MITIGATIONS.md#bug-001), [BUG-002](BUGS_AND_MITIGATIONS.md#bug-002), [BUG-003](BUGS_AND_MITIGATIONS.md#bug-003), [BUG-005](BUGS_AND_MITIGATIONS.md#bug-005), [BUG-006](BUGS_AND_MITIGATIONS.md#bug-006): build and tooling failures, all found by running the gate on a fresh setup.
- **Blind to:** behaviour.

### 2. Shared logic (unit tests)

Plain Vitest tests of code both runtimes use: the SSE and provider stream parsers, validators, the SSRF guard (every rejected address form), the context strategy, error mapping, masking.

- **Blind to:** how pieces are wired together.

### 3. Adapters and contracts

Every provider adapter runs the same **contract suite** for each port it implements (`ChatModel`, `ModelCatalog`, `ConnectionTester`), against recorded wire formats served by a fake `fetch`: event order, the request shape, auth and rate-limit failures, unreachable hosts and both kinds of abort. A new provider passes the suite or does not ship.

- **Caught:** [BUG-013](BUGS_AND_MITIGATIONS.md#bug-013): a custom `Authorization` header merged with the stored key, found by the registry test before merge.
- **Blind to:** real providers' quirks that the recordings do not show. The real-browser audit calls real OpenAI and Anthropic endpoints with fake keys to cover the error paths.

### 4. API routes (in-memory D1)

Requests go through the real Hono app with D1 simulated by `node:sqlite` and the real migrations applied: auth and the default-deny guard (a route-table test covers every registered route), ownership on every resource (IDOR tests per module), validation, SSE streaming, abort propagation and what is saved.

- **Caught:** [BUG-014](BUGS_AND_MITIGATIONS.md#bug-014): a generated migration dropped `ON DELETE SET NULL`; the route test that deletes a default connection failed.
- **Blind to:** the Workers runtime's own behaviour (see [BUG-016](BUGS_AND_MITIGATIONS.md#bug-016)) and real network timing.

### 5. UI components (jsdom)

React components with Testing Library and axe: behaviour, keyboard use, focus and accessibility rules that do not need layout.

- **Caught:** [BUG-007](BUGS_AND_MITIGATIONS.md#bug-007): arrow keys between settings tabs lost focus.
- **Blind to:** layout, colour contrast, real focus rings, timing of real clicks. jsdom has no layout engine, which is why the next layer exists.

### 6. Architecture rules

One test reads every import and fails on a forbidden direction: client code importing the Worker (other than types), shared code importing either side, or services importing adapters.

### 7. Site generator

The site's own tests build every page and check every internal link and anchor, the landmarks and headings, axe on every page, the devlog and register parsers, the Mermaid diagram pipeline, and the plan and provider snapshots.

- **Caught:** [BUG-008](BUGS_AND_MITIGATIONS.md#bug-008) (forward-slash paths 404ed on Windows), [BUG-009](BUGS_AND_MITIGATIONS.md#bug-009) (two navigation items marked current).

### 8. Real-browser audits

Playwright drives the installed Chrome:

- `pnpm app:audit` signs up a throwaway account and uses the real app through the real Worker and local D1 at 1280 px (light) and 360 px (dark). It covers axe with contrast on every screen, keys never reaching the page, real provider key rejections, the SSRF refusal, streamed chat to a fake provider, Stop reaching the provider, saved conversations and browser-direct models. `--no-workers-ai` skips the voice round trips that call Workers AI (S14–S21) and reports them as skipped, for days when the account's free Workers AI allowance is used up (RISK-22). `--seeded` signs in to a throwaway account created straight in D1, for production, where public sign-up is closed.
- `pnpm site:audit` checks every site page in both themes at both widths: axe with contrast, overflow, card links rendering as one box, the theme toggle, search and the filters.

- **Caught:** [BUG-010](BUGS_AND_MITIGATIONS.md#bug-010) (a link told apart by colour alone), [BUG-011](BUGS_AND_MITIGATIONS.md#bug-011) and [BUG-015](BUGS_AND_MITIGATIONS.md#bug-015) (radios that did not check on click), [BUG-012](BUGS_AND_MITIGATIONS.md#bug-012) (a drawer that could not be closed from the keyboard), [BUG-016](BUGS_AND_MITIGATIONS.md#bug-016) (a stopped reply not saved, because workerd ended the invocation), [BUG-017](BUGS_AND_MITIGATIONS.md#bug-017) (stat cards split into fragments; reported by the owner, and the audit now checks for it).
- **Blind to:** voice hardware. Microphones and speakers are tried by hand once voice arrives (Wave 2).

### 9. Smoke test against a deployment

`pnpm smoke -- --url <live>` checks health, the database and the auth guard on a running deployment; the app audit can also run against it with `--url`. Both run at each wave close-out.

## The process around the tests

- **Test first.** Each slice starts from failing tests for its acceptance criteria.
- **Bugs become tests.** Every register entry names the test that now guards it, and most were reproduced by a failing test before the fix.
- **[BUG-004](BUGS_AND_MITIGATIONS.md#bug-004)** came from the process itself: a mutation check that `git checkout` could not restore. Mutation checks now back the file up first.

See also: [Known gaps](KNOWN_GAPS.md) for what is deliberately not covered yet.

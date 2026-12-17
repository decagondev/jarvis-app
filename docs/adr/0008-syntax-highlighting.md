# ADR-0008: Syntax Highlighting with Shiki's Core, Loaded on Demand

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
S37 adds syntax highlighting to code blocks in replies. Replies are untrusted model output, arrive while streaming, and can use any of 25 or more languages. The first page load must not get heavier: the sign-in page and the signed-in shell are what every visit pays for. The options were:

- **highlight.js or Prism:** small and regex-based, but with coarser grammars and their own CSS themes.
- **Shiki:** VS Code's TextMate grammars, so the most accurate. The full bundle is several megabytes, and it uses a WebAssembly regex engine by default.

## Decision
- **Shiki's fine-grained core** (`shiki/core`) with its **JavaScript regex engine** (no WebAssembly to fetch or compile) and **one grammar per language**, each a literal `import()` so the bundler gives every grammar its own chunk. The highlighter module itself is imported by the code block only when a finished block needs colouring.
- **Tokens, not HTML.** The page asks Shiki for tokens (`codeToTokensBase`) and draws them as React text with a colour style. No highlighter output is ever inserted as HTML, so the sanitiser's guarantees are untouched.
- **Theme by CSS variables.** Shiki's css-variables theme names a variable per token kind; the app maps them to design tokens (`--jv-code-*`) in each theme, and the token test checks each colour meets WCAG AA on the code background in light and dark.
- **Only finished blocks are coloured.** A block streams in plain and is highlighted once its fence closes, so grammars never run on every streamed character.
- **A bundle budget in the gate** (`scripts/eval/bundle-budget.mjs`) holds the entry and the signed-in shell chunk to fixed gzipped sizes, so a heavy import that slips into either fails the gate.

## Consequences
- Accurate highlighting for 29 languages with no first-load cost. A grammar costs one extra request the first time a reply uses that language; the service worker then caches it with the other assets.
- Grammars are large (C++ is about 530 KB before compression), so loading them all up front was never an option.
- The JavaScript engine supports every grammar we ship, and a test highlights a sample in each. A grammar it can't handle would leave that language plain rather than break the reply.
- Unknown languages, plain text and Mermaid are not highlighted. S38 draws Mermaid as diagrams.

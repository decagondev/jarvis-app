// Syntax highlighting for code blocks (S37, ADR-0008). Shiki's core with its JavaScript regex engine (no
// WebAssembly) and one grammar per language, each loaded the first time a reply uses it. Nothing here is in
// the first page load: the module itself is imported on demand by the code block.
import type { HighlighterCore, LanguageRegistration } from "shiki/core";
import { languageOf } from "../../shared/markdown/code-languages";

type Grammar = { default: LanguageRegistration[] };

/** Our language ids → their Shiki grammar. Literal imports, so the bundler splits each into its own file. */
const GRAMMARS: Record<string, () => Promise<Grammar>> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  bash: () => import("shiki/langs/shellscript.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  dockerfile: () => import("shiki/langs/docker.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
};

/** The language ids that get highlighting. */
export const HIGHLIGHTED = Object.keys(GRAMMARS);

export type CodeToken = { content: string; color?: string; italic?: boolean; bold?: boolean };

const THEME = "jarvis";
let highlighter: Promise<HighlighterCore> | null = null;
const loading = new Map<string, Promise<string>>();

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore, createCssVariablesTheme }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
    return createHighlighterCore({
      themes: [createCssVariablesTheme({ name: THEME, variablePrefix: "--shiki-", fontStyle: true })],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  highlighter.catch(() => {
    highlighter = null; // a failed load (offline) is retried next time
  });
  return highlighter;
}

/** Loads a language's grammar once and returns the name Shiki knows it by. */
function loadLanguage(hl: HighlighterCore, id: string): Promise<string> {
  let p = loading.get(id);
  if (!p) {
    p = GRAMMARS[id]().then(async (mod) => {
      await hl.loadLanguage(...mod.default);
      return mod.default.at(-1)?.name ?? id;
    });
    p.catch(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

/**
 * Highlights `code` written in `lang` (any alias). Resolves to lines of coloured tokens, or null when the
 * language isn't highlighted or anything fails, in which case the block simply stays plain.
 */
export async function highlightCode(code: string, lang: string): Promise<CodeToken[][] | null> {
  const id = languageOf(lang)?.id;
  if (!id || !GRAMMARS[id]) return null;
  try {
    const hl = await getHighlighter();
    const name = await loadLanguage(hl, id);
    return hl.codeToTokensBase(code, { lang: name, theme: THEME }).map((line) =>
      line.map((t) => ({
        content: t.content,
        color: t.color,
        italic: ((t.fontStyle ?? 0) & 1) === 1 || undefined,
        bold: ((t.fontStyle ?? 0) & 2) === 2 || undefined,
      })),
    );
  } catch {
    return null;
  }
}

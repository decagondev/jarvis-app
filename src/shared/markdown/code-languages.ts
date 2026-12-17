// Code block languages: the names a model writes after ``` mapped to one id and a readable label.

type Language = { id: string; label: string; aliases?: string[] };

const LANGUAGES: Language[] = [
  { id: "typescript", label: "TypeScript", aliases: ["ts", "mts", "cts"] },
  { id: "tsx", label: "TSX" },
  { id: "javascript", label: "JavaScript", aliases: ["js", "mjs", "cjs", "node"] },
  { id: "jsx", label: "JSX" },
  { id: "python", label: "Python", aliases: ["py", "python3", "py3"] },
  { id: "go", label: "Go", aliases: ["golang"] },
  { id: "rust", label: "Rust", aliases: ["rs"] },
  { id: "java", label: "Java" },
  { id: "c", label: "C", aliases: ["h"] },
  { id: "cpp", label: "C++", aliases: ["c++", "cc", "cxx", "hpp"] },
  { id: "csharp", label: "C#", aliases: ["cs", "c#"] },
  { id: "ruby", label: "Ruby", aliases: ["rb"] },
  { id: "php", label: "PHP" },
  { id: "swift", label: "Swift" },
  { id: "kotlin", label: "Kotlin", aliases: ["kt", "kts"] },
  { id: "sql", label: "SQL", aliases: ["sqlite", "postgres", "postgresql", "mysql"] },
  { id: "bash", label: "Bash", aliases: ["sh", "shell", "zsh", "console", "shellscript"] },
  { id: "powershell", label: "PowerShell", aliases: ["ps1", "ps", "pwsh"] },
  { id: "json", label: "JSON", aliases: ["jsonc", "json5"] },
  { id: "yaml", label: "YAML", aliases: ["yml"] },
  { id: "toml", label: "TOML" },
  { id: "html", label: "HTML", aliases: ["xhtml"] },
  { id: "xml", label: "XML", aliases: ["svg"] },
  { id: "css", label: "CSS" },
  { id: "scss", label: "SCSS" },
  { id: "markdown", label: "Markdown", aliases: ["md"] },
  { id: "dockerfile", label: "Dockerfile", aliases: ["docker"] },
  { id: "diff", label: "Diff", aliases: ["patch"] },
  { id: "graphql", label: "GraphQL", aliases: ["gql"] },
  { id: "mermaid", label: "Mermaid" },
  { id: "text", label: "Text", aliases: ["txt", "plain", "plaintext"] },
];

const BY_NAME = new Map<string, Language>();
for (const lang of LANGUAGES) {
  BY_NAME.set(lang.id, lang);
  for (const alias of lang.aliases ?? []) BY_NAME.set(alias, lang);
}

/** The known language for a fence's info string (`ts`, `Python`, `ps1`…), or null. */
export function languageOf(info: string): Language | null {
  return BY_NAME.get(info.trim().toLowerCase()) ?? null;
}

/** The label shown above a code block: the language's name, the model's own word, or "Code". */
export function languageLabel(info: string): string {
  const known = languageOf(info);
  if (known) return known.label;
  const word = info.trim();
  return word && /^[\w+#.-]{1,24}$/.test(word) ? word : "Code";
}

export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id);

// Tiny client-side search. Shared by the browser and the tests, so it is plain ES with no imports.
// Index entry: { title, url, text, headings: string[] }.

const tokenise = (s) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}#]+/u)
    .filter(Boolean);

/** Every query word must match (prefix match on body words). Title hits outrank heading hits outrank body hits. */
export function search(index, query, limit = 8) {
  const words = tokenise(query);
  if (!words.length) return [];
  const results = [];
  for (const entry of index) {
    const title = entry.title.toLowerCase();
    const heads = (entry.headings || []).join(" ").toLowerCase();
    const bodyWords = tokenise(entry.text);
    let score = 0;
    let ok = true;
    for (const w of words) {
      let s = 0;
      if (title.includes(w)) s += title.startsWith(w) ? 12 : 8;
      if (heads.includes(w)) s += 4;
      if (bodyWords.some((b) => b.startsWith(w))) s += 1;
      if (!s) {
        ok = false;
        break;
      }
      score += s;
    }
    if (ok) results.push({ entry, score, snippet: snippet(entry.text, words[0]) });
  }
  results.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
  return results.slice(0, limit);
}

export function snippet(text, word) {
  const i = text.toLowerCase().indexOf(word);
  if (i < 0) return text.slice(0, 140);
  const start = Math.max(0, i - 50);
  return (start ? "…" : "") + text.slice(start, start + 150).trim() + (start + 150 < text.length ? "…" : "");
}

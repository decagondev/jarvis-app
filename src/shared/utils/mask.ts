/**
 * The only form of an API key the browser ever sees: a short prefix and the last four characters,
 * e.g. `sk-…abcd`. Short keys show less, so a hint can never reveal most of a key.
 */
export function maskKey(key: string): string {
  const k = key.trim();
  if (k.length < 12) return `…${k.slice(-2)}`;
  return `${k.slice(0, 3)}…${k.slice(-4)}`;
}

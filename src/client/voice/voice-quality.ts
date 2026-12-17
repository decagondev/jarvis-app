// The better voices a browser offers (S43). Edge's online voices say "(Natural)", Safari's downloaded ones
// "(Enhanced)" or "(Premium)", and some engines "Neural". They sound far more like a person than the rest,
// so they're listed first and used when no voice has been chosen.

const BETTER = /(?:^|[\s(])(natural|enhanced|premium|neural)(?:[\s)]|$)/i;

export const isHighQualityVoice = (name: string) => BETTER.test(name);

type Named = { name: string; lang: string };

/** The better voices first, then by language and name. */
export function rankVoices<T extends Named>(voices: readonly T[]): T[] {
  return [...voices].sort(
    (a, b) =>
      Number(isHighQualityVoice(b.name)) - Number(isHighQualityVoice(a.name)) ||
      a.lang.localeCompare(b.lang) ||
      a.name.localeCompare(b.name),
  );
}

/**
 * A better voice for `lang`: one for the exact locale, else for the language. None means the browser's own
 * default, which already follows the language.
 */
export function preferredVoice<T extends Named>(voices: readonly T[], lang: string | undefined): T | undefined {
  if (!lang) return undefined;
  const better = rankVoices(voices).filter((v) => isHighQualityVoice(v.name));
  const want = lang.toLowerCase();
  const base = want.split("-")[0];
  return (
    better.find((v) => v.lang.toLowerCase() === want) ??
    better.find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base)
  );
}

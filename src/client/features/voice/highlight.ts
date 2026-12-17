// Highlights the sentence being spoken inside a rendered reply (S17), using the CSS Custom Highlight API so
// the sanitised Markdown DOM is never changed. Browsers without the API simply show no highlight.
import { type RefObject, useEffect, useRef } from "react";

export const SPOKEN_HIGHLIGHT = "jarvis-spoken";

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Finds `sentence` in the text under `root`, comparing letters and digits only (the spoken text has no
 * Markdown, link addresses or punctuation differences). Searches from `from` (an index in that letters-only
 * text) first, so a repeated sentence highlights the next occurrence. Returns the DOM range and where it
 * starts and ends, or null when the sentence isn't on screen (a code note, a link read as "a link").
 */
export function findSpokenRange(
  root: Node,
  sentence: string,
  from = 0,
): { range: Range; start: number; end: number } | null {
  const needle = [...sentence]
    .filter((c) => WORD_CHAR.test(c))
    .map((c) => c.toLowerCase()[0])
    .join("");
  if (!needle) return null;
  const doc = root.ownerDocument ?? (root as Document);
  // Text marked `data-no-speak` (a code block's language and Copy button) is never matched.
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, {
    acceptNode: (node) =>
      node.parentElement?.closest("[data-no-speak]") ? 2 /* FILTER_REJECT */ : 1 /* FILTER_ACCEPT */,
  });
  let hay = "";
  const at: [Node, number][] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    for (let i = 0; i < text.length; i++) {
      if (!WORD_CHAR.test(text[i])) continue;
      hay += text[i].toLowerCase()[0];
      at.push([node, i]);
    }
  }
  let start = hay.indexOf(needle, from);
  if (start < 0 && from > 0) start = hay.indexOf(needle);
  if (start < 0) return null;
  const end = start + needle.length;
  const range = doc.createRange();
  range.setStart(at[start][0], at[start][1]);
  range.setEnd(at[end - 1][0], at[end - 1][1] + 1);
  return { range, start, end };
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

/** Highlights `sentence` inside `ref`'s element while it is spoken; `html` re-runs it as the reply grows. */
export function useSpokenHighlight(ref: RefObject<HTMLElement | null>, sentence: string | null, html: string) {
  const last = useRef<{ sentence: string; start: number; end: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger: the reply re-rendered
  useEffect(() => {
    const root = ref.current;
    if (!sentence || !root) {
      if (!sentence) last.current = null;
      return;
    }
    // The same sentence re-found after the reply re-rendered stays put; a new one is looked for after it.
    const from = last.current ? (last.current.sentence === sentence ? last.current.start : last.current.end) : 0;
    const found = findSpokenRange(root, sentence, from);
    if (!found) return;
    last.current = { sentence, start: found.start, end: found.end };
    const registry = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights;
    const Highlight = (globalThis as { Highlight?: HighlightCtor }).Highlight;
    if (!registry || !Highlight) return;
    registry.set(SPOKEN_HIGHLIGHT, new Highlight(found.range));
    return () => registry.delete(SPOKEN_HIGHLIGHT);
  }, [ref, sentence, html]);
}

export const UNSPOKEN_HIGHLIGHT = "jarvis-unspoken";

/**
 * The part of a reply that wasn't read aloud (S42): everything after `lastShown`, the last sentence said, or the
 * whole reply when nothing was. Null when that sentence can't be found on screen.
 */
export function unspokenRange(root: Node, lastShown: string | undefined): Range | null {
  const doc = root.ownerDocument ?? (root as Document);
  const range = doc.createRange();
  range.selectNodeContents(root);
  if (!lastShown) return range;
  const found = findSpokenRange(root, lastShown);
  if (!found) return null;
  range.setStart(found.range.endContainer, found.range.endOffset);
  return range;
}

/** Marks what wasn't read aloud inside `ref`'s element while `cut` is set; `html` re-runs it as the reply changes. */
export function useUnspokenMark(ref: RefObject<HTMLElement | null>, cut: { shown?: string } | null, html: string) {
  const shown = cut ? (cut.shown ?? "") : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger: the reply re-rendered
  useEffect(() => {
    const root = ref.current;
    const registry = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights;
    const Highlight = (globalThis as { Highlight?: HighlightCtor }).Highlight;
    if (shown === null || !root || !registry || !Highlight) return;
    const range = unspokenRange(root, shown || undefined);
    if (!range) return;
    registry.set(UNSPOKEN_HIGHLIGHT, new Highlight(range));
    return () => registry.delete(UNSPOKEN_HIGHLIGHT);
  }, [ref, shown, html]);
}

import { checkFetchUrl } from "../../../shared/net/base-url";
import { type PageText, WebToolError } from "../../../shared/ports/web";
import { htmlToText } from "../../../shared/web/readable";
import type { FetchLike } from "../openai-compatible/tester";

export type PageLimits = { maxBytes: number; timeoutMs: number; maxRedirects: number; maxChars: number };
export const PAGE_LIMITS: Readonly<PageLimits> = {
  maxBytes: 1_000_000,
  timeoutMs: 8_000,
  maxRedirects: 4,
  maxChars: 20_000,
};

const TEXT_TYPES = ["text/html", "application/xhtml+xml", "text/plain"];

/** Reads at most `max` bytes of a body, then stops the download. */
async function readCapped(res: Response, max: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) return { bytes: new Uint8Array(), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = max - size;
    if (value.byteLength >= room) {
      chunks.push(value.subarray(0, room));
      size += room;
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return { bytes, truncated };
}

/**
 * Fetches a public web page for the web fetch tool (S25, RISK-04). Every hop, the first and each redirect, goes
 * through the SSRF guard; redirects are followed by hand so none skips it. Only text pages, at most 1 MB, within
 * 8 seconds. Failures are `WebToolError`s with a message for the model.
 */
export async function fetchPublicPage(
  fetchImpl: FetchLike,
  raw: string,
  opts: { signal: AbortSignal; allowPrivate?: boolean; limits?: Partial<PageLimits> },
): Promise<PageText> {
  const limits = { ...PAGE_LIMITS, ...opts.limits };
  const signal = AbortSignal.any([opts.signal, AbortSignal.timeout(limits.timeoutMs)]);
  let target = raw;
  for (let hop = 0; ; hop++) {
    const check = checkFetchUrl(target, { allowPrivate: opts.allowPrivate });
    if (!check.ok) throw new WebToolError(check.reason);
    let res: Response;
    try {
      res = await fetchImpl(check.url, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: { accept: "text/html,application/xhtml+xml,text/plain;q=0.9", "user-agent": "Jarvis-assistant/0.1" },
      });
    } catch (err) {
      if (opts.signal.aborted) throw err;
      throw new WebToolError(signal.aborted ? "The page took too long to answer." : "The page couldn't be reached.");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!location) throw new WebToolError("The page redirected without saying where.");
      if (hop >= limits.maxRedirects) throw new WebToolError("The page redirected too many times.");
      target = new URL(location, check.url).toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new WebToolError(`The page answered ${res.status}${res.statusText ? ` ${res.statusText}` : ""}.`);
    }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type && !TEXT_TYPES.includes(type)) {
      await res.body?.cancel().catch(() => undefined);
      throw new WebToolError(`That address isn't a readable page (it's ${type.slice(0, 60)}).`);
    }
    let body: { bytes: Uint8Array; truncated: boolean };
    try {
      body = await readCapped(res, limits.maxBytes);
    } catch (err) {
      if (opts.signal.aborted) throw err;
      throw new WebToolError("The page took too long to answer.");
    }
    const decoded = new TextDecoder("utf-8").decode(body.bytes);
    const page = type === "text/plain" ? { title: "", text: decoded.trim() } : htmlToText(decoded);
    const long = page.text.length > limits.maxChars;
    return {
      url: check.url,
      title: page.title,
      text: long ? page.text.slice(0, limits.maxChars) : page.text,
      truncated: body.truncated || long,
    };
  }
}

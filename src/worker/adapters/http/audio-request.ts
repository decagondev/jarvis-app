import { FRIENDLY_ERRORS, providerErrorFromHttp } from "../../../shared/errors";
import type { FetchLike } from "../../../shared/llm/http/url";
import { type SpeechAudio, SpeechError } from "../../../shared/ports/speech";

/** How long a provider may take to start sending audio. */
export const TTS_TIMEOUT_MS = 30_000;

/**
 * POSTs a synthesis request and hands back the audio stream as it arrives. No redirects; failures become
 * {@link SpeechError}s without the response body; an abort rejects with the AbortError.
 */
export async function postForAudio(
  fetchImpl: FetchLike,
  url: string,
  headers: Headers,
  body: unknown,
  signal: AbortSignal,
  fallbackType = "audio/mpeg",
): Promise<SpeechAudio> {
  headers.set("content-type", "application/json");
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(TTS_TIMEOUT_MS)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new SpeechError({ kind: "network", message: FRIENDLY_ERRORS.network });
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new SpeechError(providerErrorFromHttp(res.ok ? 502 : res.status, text));
  }
  const type = res.headers.get("content-type") ?? "";
  return { stream: res.body, contentType: type.startsWith("audio/") ? type : fallbackType };
}

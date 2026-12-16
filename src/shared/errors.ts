/** Normalised provider failure kinds, shared by every adapter and shown with friendly text in the UI. */
export const PROVIDER_ERROR_KINDS = [
  "auth",
  "rate_limit",
  "context_length",
  "bad_request",
  "not_found",
  "upstream",
  "network",
] as const;
export type ProviderErrorKind = (typeof PROVIDER_ERROR_KINDS)[number];

/** A failure safe to show: a kind and a short message. Never contains a key or a raw response body. */
export type ProviderError = {
  kind: ProviderErrorKind;
  message: string;
  httpStatus?: number;
  /** Extra advice shown after the friendly message (for example how to let the browser reach Ollama). */
  hint?: string;
};

export const FRIENDLY_ERRORS: Record<ProviderErrorKind, string> = {
  auth: "The provider rejected your API key. Check the connection in Settings.",
  rate_limit: "The provider is rate limiting you. Wait a moment and try again.",
  context_length: "This conversation is too long for the model. Start a new conversation or pick a larger model.",
  bad_request: "The provider refused the request. The model id may be wrong for this connection.",
  not_found: "The provider does not know this model. Pick another model in Settings.",
  upstream: "The provider had a problem. Try again in a moment.",
  network: "The provider could not be reached.",
};

/** Maps an HTTP failure (status plus a short peek at the body) to a {@link ProviderError}. */
export function providerErrorFromHttp(status: number, bodyText: string): ProviderError {
  const body = bodyText.slice(0, 2000).toLowerCase();
  if (status === 401 || status === 403) return { kind: "auth", message: FRIENDLY_ERRORS.auth, httpStatus: status };
  if (status === 429) return { kind: "rate_limit", message: FRIENDLY_ERRORS.rate_limit, httpStatus: status };
  if (/context[_ ]length|maximum context|too many tokens|prompt is too long|context window/.test(body)) {
    return { kind: "context_length", message: FRIENDLY_ERRORS.context_length, httpStatus: status };
  }
  if (status === 404) return { kind: "not_found", message: FRIENDLY_ERRORS.not_found, httpStatus: status };
  if (status >= 400 && status < 500) {
    if (/model/.test(body) && /(not found|does not exist|invalid|unknown)/.test(body)) {
      return { kind: "not_found", message: FRIENDLY_ERRORS.not_found, httpStatus: status };
    }
    return { kind: "bad_request", message: FRIENDLY_ERRORS.bad_request, httpStatus: status };
  }
  return { kind: "upstream", message: FRIENDLY_ERRORS.upstream, httpStatus: status };
}

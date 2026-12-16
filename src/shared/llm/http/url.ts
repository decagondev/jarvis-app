/** `fetch` as the adapters use it, injectable so tests (and the Worker's container) can supply their own. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const joinUrl = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, "")}${path}`;

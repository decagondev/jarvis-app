/** Outcome of a cheap authenticated call to a provider. Never carries the key or the raw response. */
export type ConnectionTestResult =
  | { status: "ok"; latencyMs: number }
  | { status: "auth_error"; message: string }
  | { status: "upstream_error"; message: string; httpStatus: number }
  | { status: "network_error"; message: string };

/** Checks that a connection's base URL and key work (ARCHITECTURE.md §2, interface segregation). */
export interface ConnectionTester {
  test(signal: AbortSignal): Promise<ConnectionTestResult>;
}

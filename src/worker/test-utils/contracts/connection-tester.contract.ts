// Shared contract for every ConnectionTester (Liskov): run against each provider kind with a fake
// HTTP server that only answers 200 when the request carries that kind's credentials correctly.
import { expect, it } from "vitest";
import type { ConnectionTester } from "../../../shared/ports/connection-tester";
import type { FetchLike } from "../../adapters/http/test-request";

export type FakeServer = { fetch: FetchLike; requests: { url: string; headers: Headers; init?: RequestInit }[] };

/** An in-process "HTTP server": answers via `handler`, records every request. */
export function fakeServer(handler: (url: URL, headers: Headers) => Response | Promise<Response>): FakeServer {
  const requests: FakeServer["requests"] = [];
  return {
    requests,
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      requests.push({ url: input, headers, init });
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return handler(new URL(input), headers);
    },
  };
}

export type TesterFactory = (opts: { apiKey: string | null; fetch: FetchLike }) => ConnectionTester;

/**
 * `accepts(url, headers, key)` says whether a request is correctly authenticated for this kind.
 * `keyRequired` false means the kind must also work without a key.
 */
export function connectionTesterContract(opts: {
  make: TesterFactory;
  accepts: (url: URL, headers: Headers, key: string) => boolean;
  keyRequired: boolean;
}) {
  const GOOD = "good-key-0123456789";
  const server = () =>
    fakeServer((url, headers) =>
      opts.accepts(url, headers, GOOD) ||
      (!opts.keyRequired && !headers.has("authorization") && !headers.has("x-api-key"))
        ? Response.json({ data: [] })
        : new Response("unauthorised", { status: 401 }),
    );
  const signal = () => new AbortController().signal;

  it("reports ok for a correctly authenticated GET without following redirects", async () => {
    const s = server();
    expect((await opts.make({ apiKey: GOOD, fetch: s.fetch }).test(signal())).status).toBe("ok");
    expect(s.requests[0].init?.method).toBe("GET");
    expect(s.requests[0].init?.redirect).toBe("manual");
  });

  it("reports a wrong key as an auth error that does not contain the key", async () => {
    const result = await opts.make({ apiKey: "wrong-key-abcdef", fetch: server().fetch }).test(signal());
    expect(result.status).toBe("auth_error");
    expect(JSON.stringify(result)).not.toContain("wrong-key-abcdef");
  });

  it("reports a 5xx as an upstream error and a redirect as not followed", async () => {
    const down = fakeServer(() => new Response("", { status: 502 }));
    expect(await opts.make({ apiKey: GOOD, fetch: down.fetch }).test(signal())).toMatchObject({
      status: "upstream_error",
      httpStatus: 502,
    });
    const moved = fakeServer(
      () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }),
    );
    expect(await opts.make({ apiKey: GOOD, fetch: moved.fetch }).test(signal())).toMatchObject({ httpStatus: 302 });
  });

  it("reports an unreachable host and an abort as network errors", async () => {
    const dead = fakeServer(() => Promise.reject(new TypeError("fetch failed")));
    expect((await opts.make({ apiKey: GOOD, fetch: dead.fetch }).test(signal())).status).toBe("network_error");
    const ac = new AbortController();
    ac.abort();
    expect((await opts.make({ apiKey: GOOD, fetch: server().fetch }).test(ac.signal)).status).toBe("network_error");
  });

  if (!opts.keyRequired) {
    it("works without a key and sends no credentials", async () => {
      const s = server();
      expect((await opts.make({ apiKey: null, fetch: s.fetch }).test(signal())).status).toBe("ok");
      expect(s.requests[0].headers.has("authorization")).toBe(false);
    });
  }
}

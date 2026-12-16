// Shared contract for every ModelCatalog (Liskov): each kind parses its recorded fixture into the same
// normalised shape and maps failures to the same CatalogError kinds.
import { expect, it } from "vitest";
import { CatalogError, type ModelCatalog, type ModelInfo } from "../../../shared/ports/models";
import type { FetchLike } from "../../adapters/http/test-request";
import { fakeServer } from "./connection-tester.contract";

export function modelCatalogContract(opts: {
  make: (fetch: FetchLike) => ModelCatalog;
  /** The path the catalog must call, e.g. `/v1/models`. */
  path: string;
  fixture: unknown;
  expected: ModelInfo[];
}) {
  const signal = () => new AbortController().signal;

  it("parses the recorded fixture into normalised models", async () => {
    const s = fakeServer((url) =>
      url.pathname === opts.path ? Response.json(opts.fixture) : new Response("", { status: 404 }),
    );
    expect(await opts.make(s.fetch).list(signal())).toEqual(opts.expected);
    expect(s.requests[0].init?.redirect).toBe("manual");
  });

  it("maps 401, 5xx, non-JSON and unreachable to CatalogError kinds", async () => {
    const cases: [FetchLike, string][] = [
      [fakeServer(() => new Response("", { status: 401 })).fetch, "auth"],
      [fakeServer(() => new Response("", { status: 503 })).fetch, "upstream"],
      [fakeServer(() => new Response("<html>", { status: 200 })).fetch, "upstream"],
      [fakeServer(() => Promise.reject(new TypeError("fetch failed"))).fetch, "network"],
    ];
    for (const [fetchImpl, kind] of cases) {
      const err = await opts
        .make(fetchImpl)
        .list(signal())
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(CatalogError);
      expect((err as CatalogError).kind).toBe(kind);
    }
  });

  it("ignores malformed entries", async () => {
    const s = fakeServer(() => Response.json({ data: [null, 7, { nope: true }], models: [null] }));
    expect(await opts.make(s.fetch).list(signal())).toEqual([]);
  });
}

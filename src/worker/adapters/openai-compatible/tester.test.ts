import { describe, expect, it, vi } from "vitest";
import { createOpenAICompatibleTester, type FetchLike } from "./tester";

const KEY = "sk-test-0123456789abcdef";

function tester(fetchImpl: FetchLike) {
  return createOpenAICompatibleTester({ baseUrl: "https://api.example.com/v1/", apiKey: KEY, fetch: fetchImpl });
}

describe("OpenAI-compatible connection tester (S06)", () => {
  it("lists models with a bearer key and reports ok", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json({ data: [] }));
    const result = await tester(fetchImpl).test(new AbortController().signal);
    expect(result.status).toBe("ok");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.example.com/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(init?.redirect).toBe("manual");
  });

  it("reports a rejected key as an auth error without echoing it", async () => {
    for (const status of [401, 403]) {
      const result = await tester(async () => new Response("bad key", { status })).test(new AbortController().signal);
      expect(result.status).toBe("auth_error");
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });

  it("reports other HTTP failures as upstream errors with the status", async () => {
    const result = await tester(async () => new Response("", { status: 503 })).test(new AbortController().signal);
    expect(result).toMatchObject({ status: "upstream_error", httpStatus: 503 });
  });

  it("reports an unreachable host as a network error", async () => {
    const result = await tester(async () => {
      throw new TypeError("fetch failed");
    }).test(new AbortController().signal);
    expect(result.status).toBe("network_error");
  });

  it("sends no authorization header when there is no key", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json({}));
    await createOpenAICompatibleTester({ baseUrl: "https://x.test/v1", apiKey: null, fetch: fetchImpl }).test(
      new AbortController().signal,
    );
    expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).has("authorization")).toBe(false);
  });
});

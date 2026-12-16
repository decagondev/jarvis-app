import { describe, expect, it } from "vitest";
import { providerErrorFromHttp } from "./errors";

describe("provider error mapping", () => {
  it.each([
    [401, "", "auth"],
    [403, "", "auth"],
    [429, "slow down", "rate_limit"],
    [400, '{"error":{"code":"context_length_exceeded"}}', "context_length"],
    [400, "prompt is too long: 250000 tokens", "context_length"],
    [404, "", "not_found"],
    [400, '{"error":"model `gpt-9` does not exist"}', "not_found"],
    [400, "bad temperature", "bad_request"],
    [500, "", "upstream"],
    [529, "overloaded", "upstream"],
  ])("maps HTTP %i (%s) to %s", (status, body, kind) => {
    expect(providerErrorFromHttp(status, body).kind).toBe(kind);
  });

  it("never echoes the response body", () => {
    expect(JSON.stringify(providerErrorFromHttp(400, "secret sk-abc in body"))).not.toContain("sk-abc");
  });
});

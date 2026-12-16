import { describe, expect, it } from "vitest";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind } from "../../shared/providers/presets";
import { connectionTesterContract, fakeServer } from "../test-utils/contracts/connection-tester.contract";
import { createProviderRegistry } from "./registry";

const registry = createProviderRegistry();
const APP = "https://jarvis.test";

/** How each kind must authenticate its test call, and against which path. */
const EXPECT: Record<ProviderKind, (url: URL, h: Headers, key: string) => boolean> = {
  openai: (u, h, k) => u.pathname === "/v1/models" && h.get("authorization") === `Bearer ${k}`,
  anthropic: (u, h, k) =>
    u.pathname === "/v1/models" && h.get("x-api-key") === k && h.get("anthropic-version") === "2023-06-01",
  openrouter: (u, h, k) =>
    u.pathname === "/api/v1/key" && h.get("authorization") === `Bearer ${k}` && h.get("http-referer") === APP,
  groq: (u, h, k) => u.pathname === "/openai/v1/models" && h.get("authorization") === `Bearer ${k}`,
  xai: (u, h, k) => u.pathname === "/v1/models" && h.get("authorization") === `Bearer ${k}`,
  ollama: (u, h, k) => u.pathname === "/v1/models" && h.get("authorization") === `Bearer ${k}`,
  custom: (u, h, k) => u.pathname === "/v1/models" && h.get("authorization") === `Bearer ${k}`,
  elevenlabs: (u, h, k) => u.pathname === "/v1/voices" && h.get("xi-api-key") === k && !h.has("authorization"),
};

describe("provider registry (S07)", () => {
  it("ElevenLabs is voices only: a tester, but no chat and no model catalogue (S16)", () => {
    const eleven = registry.get("elevenlabs");
    expect(eleven.capabilities).toEqual(["tts"]);
    expect(eleven.createChat).toBeUndefined();
    expect(eleven.createCatalog).toBeUndefined();
  });

  it("has a preset with a tester for every shared provider kind", () => {
    expect(registry.list().map((p) => p.kind)).toEqual([...PROVIDER_KINDS]);
  });

  it("sends custom headers, and a stored key wins over a custom Authorization header", async () => {
    const s = fakeServer(() => Response.json({}));
    await registry
      .get("custom")
      .createTester(
        {
          kind: "custom",
          baseUrl: "https://llm.example.com/v1",
          apiKey: "k",
          extraHeaders: { "X-Gateway": "g", Authorization: "Basic spoof" },
        },
        { fetch: s.fetch, appOrigin: APP },
      )
      .test(new AbortController().signal);
    expect(s.requests[0].headers.get("x-gateway")).toBe("g");
    expect(s.requests[0].headers.get("authorization")).toBe("Bearer k");
  });
});

for (const kind of PROVIDER_KINDS) {
  describe(`ConnectionTester contract: ${kind}`, () => {
    const preset = registry.get(kind);
    connectionTesterContract({
      keyRequired: preset.keyRequired,
      accepts: EXPECT[kind],
      make: ({ apiKey, fetch }) =>
        preset.createTester(
          { kind, baseUrl: PROVIDER_PRESETS[kind].defaultBaseUrl, apiKey, extraHeaders: {} },
          { fetch, appOrigin: APP },
        ),
    });
  });
}

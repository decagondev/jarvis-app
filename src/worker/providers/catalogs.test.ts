import { describe, expect, it } from "vitest";
import type { ModelInfo } from "../../shared/ports/models";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind } from "../../shared/providers/presets";
import { fakeServer } from "../test-utils/contracts/connection-tester.contract";
import { modelCatalogContract } from "../test-utils/contracts/model-catalog.contract";
import { createProviderRegistry } from "./registry";

const registry = createProviderRegistry();

// Trimmed recordings of each provider's real response shape.
const FIXTURES: Record<
  Exclude<ProviderKind, "elevenlabs">,
  { path: string; fixture: unknown; expected: ModelInfo[] }
> = {
  openai: {
    path: "/v1/models",
    fixture: {
      object: "list",
      data: [
        { id: "gpt-4.1-mini", object: "model", owned_by: "system" },
        { id: "text-embedding-3-small", object: "model" },
        { id: "whisper-1", object: "model" },
        { id: "gpt-4o-mini-tts", object: "model" },
      ],
    },
    expected: [{ id: "gpt-4.1-mini", label: "gpt-4.1-mini" }],
  },
  anthropic: {
    path: "/v1/models",
    fixture: {
      data: [{ type: "model", id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5", created_at: "2025-09-29" }],
      has_more: false,
    },
    expected: [{ id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", supportsTools: true, supportsVision: true }],
  },
  openrouter: {
    path: "/api/v1/models",
    fixture: {
      data: [
        {
          id: "meta-llama/llama-3.3-70b-instruct",
          name: "Meta: Llama 3.3 70B Instruct",
          context_length: 131072,
          pricing: { prompt: "0.00000013", completion: "0.0000004" },
          architecture: { input_modalities: ["text"] },
          supported_parameters: ["tools", "temperature"],
        },
      ],
    },
    expected: [
      {
        id: "meta-llama/llama-3.3-70b-instruct",
        label: "Meta: Llama 3.3 70B Instruct",
        contextWindow: 131072,
        supportsTools: true,
        supportsVision: false,
        pricing: { inputPerMTok: 0.13, outputPerMTok: 0.4 },
      },
    ],
  },
  groq: {
    path: "/openai/v1/models",
    fixture: { object: "list", data: [{ id: "llama-3.3-70b-versatile", object: "model", context_window: 131072 }] },
    expected: [{ id: "llama-3.3-70b-versatile", label: "llama-3.3-70b-versatile", contextWindow: 131072 }],
  },
  xai: {
    path: "/v1/models",
    fixture: { object: "list", data: [{ id: "grok-4", object: "model", owned_by: "xai" }] },
    expected: [{ id: "grok-4", label: "grok-4" }],
  },
  ollama: {
    path: "/api/tags",
    fixture: { models: [{ name: "llama3.2:latest", model: "llama3.2:latest", size: 2019393189 }] },
    expected: [{ id: "llama3.2:latest", label: "llama3.2:latest" }],
  },
  custom: {
    path: "/v1/models",
    fixture: { data: [{ id: "my-model" }] },
    expected: [{ id: "my-model", label: "my-model" }],
  },
};

// Every kind that lists models runs the contract; kinds without the capability have no catalogue (S16).
const CATALOG_KINDS = PROVIDER_KINDS.filter((k) => PROVIDER_PRESETS[k].capabilities.includes("models"));

it("every kind with the models capability has a catalogue, and no other kind does", () => {
  for (const kind of PROVIDER_KINDS) {
    expect(Boolean(registry.get(kind).createCatalog), kind).toBe(CATALOG_KINDS.includes(kind));
  }
});

for (const kind of CATALOG_KINDS) {
  describe(`ModelCatalog contract: ${kind}`, () => {
    const preset = registry.get(kind);
    modelCatalogContract({
      ...FIXTURES[kind as keyof typeof FIXTURES],
      make: (fetch) => {
        const catalog = preset.createCatalog?.(
          { kind, baseUrl: PROVIDER_PRESETS[kind].defaultBaseUrl, apiKey: "k", extraHeaders: {} },
          { fetch, appOrigin: "https://jarvis.test" },
        );
        if (!catalog) throw new Error(`${kind} has no catalog`);
        return catalog;
      },
    });
  });
}

describe("catalog capability", () => {
  it("every preset with the models capability has a catalog", () => {
    for (const preset of registry.list()) {
      expect(Boolean(preset.createCatalog)).toBe(preset.capabilities.includes("models"));
    }
  });

  it("finds Ollama's native API beside a /v1 base URL and sends the key", async () => {
    const s = fakeServer(() => Response.json({ models: [] }));
    await registry
      .get("ollama")
      .createCatalog?.(
        { kind: "ollama", baseUrl: "https://ollama.example.com/v1/", apiKey: "tok", extraHeaders: {} },
        { fetch: s.fetch, appOrigin: "x" },
      )
      .list(new AbortController().signal);
    expect(s.requests[0].url).toBe("https://ollama.example.com/api/tags");
    expect(s.requests[0].headers.get("authorization")).toBe("Bearer tok");
  });
});

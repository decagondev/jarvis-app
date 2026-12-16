import { describe, expect, it } from "vitest";
import { PROVIDER_KINDS, PROVIDER_PRESETS } from "../../shared/providers/presets";
import { anthropicWire, chatModelContract, openAIWire } from "../test-utils/contracts/chat-model.contract";
import { createProviderRegistry } from "./registry";

const registry = createProviderRegistry();
const WIRE = { anthropic: anthropicWire } as const;

describe("chat capability", () => {
  it("every chat preset has a chat adapter", () => {
    const missing = registry
      .list()
      .filter((p) => p.capabilities.includes("chat") && !p.createChat)
      .map((p) => p.kind);
    expect(missing).toEqual([]);
  });
});

// Every kind that chats runs the contract; kinds without the capability have no chat model (S16).
const CHAT_KINDS = PROVIDER_KINDS.filter((k) => PROVIDER_PRESETS[k].capabilities.includes("chat"));

it("every kind with the chat capability has a chat model, and no other kind does", () => {
  for (const kind of PROVIDER_KINDS) {
    expect(Boolean(registry.get(kind).createChat), kind).toBe(CHAT_KINDS.includes(kind));
  }
});

for (const kind of CHAT_KINDS) {
  describe(`ChatModel contract: ${kind}`, () => {
    chatModelContract({
      wire: kind in WIRE ? WIRE[kind as keyof typeof WIRE] : openAIWire,
      make: (fetch) => {
        const chat = registry
          .get(kind)
          .createChat?.(
            { kind, baseUrl: PROVIDER_PRESETS[kind].defaultBaseUrl, apiKey: "k", extraHeaders: {} },
            { fetch, appOrigin: "https://jarvis.test" },
          );
        if (!chat) throw new Error(`${kind} has no chat adapter`);
        return chat;
      },
    });
  });
}

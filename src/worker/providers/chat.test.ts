import { describe, expect, it } from "vitest";
import { PROVIDER_KINDS, PROVIDER_PRESETS } from "../../shared/providers/presets";
import { chatModelContract, openAIWire } from "../test-utils/contracts/chat-model.contract";
import { createProviderRegistry } from "./registry";

const registry = createProviderRegistry();
/** Anthropic's streaming adapter arrives in S10; remove it from here then. */
const PENDING_CHAT = ["anthropic"];

describe("chat capability", () => {
  it("every chat preset has a chat adapter (except those still pending)", () => {
    const missing = registry
      .list()
      .filter((p) => p.capabilities.includes("chat") && !p.createChat)
      .map((p) => p.kind);
    expect(missing).toEqual(PENDING_CHAT);
  });
});

for (const kind of PROVIDER_KINDS.filter((k) => !PENDING_CHAT.includes(k))) {
  describe(`ChatModel contract: ${kind}`, () => {
    chatModelContract({
      wire: openAIWire,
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

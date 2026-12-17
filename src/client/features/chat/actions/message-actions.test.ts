import { describe, expect, it } from "vitest";
import type { StoredMessage } from "../../../../shared/validators/conversations";
import type { ChatMessageView } from "../useChat";
import { matchStored } from "./message-actions";

const stored = (id: string, role: "user" | "assistant", extra: Partial<StoredMessage> = {}): StoredMessage => ({
  id,
  role,
  content: id,
  partial: false,
  modelId: null,
  providerKind: null,
  ttftMs: null,
  createdAt: 1,
  ...extra,
});

describe("matchStored (S46)", () => {
  it("matches the messages on screen to the stored ones in order, skipping replies that were never kept", () => {
    const shown: ChatMessageView[] = [
      { id: "m1", role: "user", content: "Hi" },
      { id: "m2", role: "assistant", content: "", status: "error" },
      { id: "m3", role: "user", content: "Hi again" },
      { id: "m4", role: "assistant", content: "Hello", status: "done" },
      { id: "m5", role: "user", content: "Not saved yet" },
    ];
    const versions = [
      { id: "s4a", content: "x", partial: false, modelId: null, providerKind: null, createdAt: 1 },
      { id: "s4", content: "Hello", partial: false, modelId: null, providerKind: null, createdAt: 2 },
    ];
    const found = matchStored(shown, [
      stored("s1", "user"),
      stored("s3", "user"),
      stored("s4", "assistant", { versions }),
    ]);
    expect([...found.entries()]).toEqual([
      ["m1", { id: "s1" }],
      ["m3", { id: "s3" }],
      ["m4", { id: "s4", versions }],
    ]);
  });

  it("matches nothing when nothing is stored", () => {
    expect(matchStored([{ id: "m1", role: "user", content: "Hi" }], []).size).toBe(0);
  });
});

import { describe, expect, it, vi } from "vitest";
import { trimLastReply } from "./trim-reply";

const wait = vi.fn(async () => {});

describe("trimLastReply (S20)", () => {
  it("tries again while the reply is still being saved, then succeeds", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ status: 409, error: "no_reply" })
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce({ status: 200 });
    expect(await trimLastReply("c1", "Hello.", { send, wait })).toBe(true);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledWith("c1", "Hello.");
  });

  it("gives up at once on a refusal, after the attempts on a reply that never appears, and never sends nothing", async () => {
    const refused = vi.fn().mockResolvedValue({ status: 409, error: "not_a_prefix" });
    expect(await trimLastReply("c1", "Hi", { send: refused, wait })).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
    const missing = vi.fn().mockResolvedValue({ status: 409, error: "no_reply" });
    expect(await trimLastReply("c1", "Hi", { send: missing, wait, attempts: 3 })).toBe(false);
    expect(missing).toHaveBeenCalledTimes(3);
    const none = vi.fn();
    expect(await trimLastReply("c1", "  ", { send: none, wait })).toBe(false);
    expect(none).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import { maskKey } from "./mask";

describe("maskKey", () => {
  it("shows a three-character prefix and the last four characters", () => {
    expect(maskKey("sk-proj-0123456789abcd")).toBe("sk-…abcd");
  });

  it("trims whitespace before masking", () => {
    expect(maskKey("  sk-proj-0123456789abcd \n")).toBe("sk-…abcd");
  });

  it("reveals at most two characters of a short key", () => {
    expect(maskKey("short-key")).toBe("…ey");
  });

  it("never contains the middle of the key", () => {
    const key = "sk-SECRETMIDDLEPART-wxyz";
    expect(maskKey(key)).not.toContain("SECRETMIDDLEPART");
  });
});

import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script without type declarations
import { assertTestReport } from "./gate.mjs";

const ok = { success: true, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, numPassedTests: 3 };

describe("eval gate test-report check", () => {
  it("accepts a clean run", () => {
    expect(assertTestReport(ok)).toEqual([]);
  });
  it.each([
    [{ numFailedTests: 1, success: false }, "1 failed"],
    [{ numPendingTests: 2 }, "2 skipped"],
    [{ numTodoTests: 1 }, "1 todo"],
    [{ numPassedTests: 0 }, "no tests ran"],
  ])("rejects %o", (patch, problem) => {
    expect(assertTestReport({ ...ok, ...patch })).toContain(problem);
  });
});

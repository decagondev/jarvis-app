import { describe, expect, it } from "vitest";
import { PROVIDER_ERROR_KINDS } from "../../../shared/errors";
import { spokenError } from "./spoken-error";

describe("spokenError (S27)", () => {
  it("has a short sentence for every provider failure, never the raw message", () => {
    for (const kind of PROVIDER_ERROR_KINDS) {
      const said = spokenError({ kind, message: "secret upstream body" });
      expect(said).not.toContain("secret");
      expect(said.length).toBeLessThan(90);
    }
  });

  it("speaks rate limits and missing models from the start of a turn, with a fallback line", () => {
    expect(spokenError({ kind: "start", code: "rate_limited", message: "x" })).toMatch(/few seconds/);
    expect(spokenError({ kind: "start", code: "no_model", message: "x" })).toMatch(/Choose one in Settings/);
    expect(spokenError({ kind: "start", code: "http", message: "x" })).toBe("Sorry, I couldn't start that reply.");
    expect(spokenError(undefined)).toBe("Sorry, something went wrong with that reply.");
  });
});

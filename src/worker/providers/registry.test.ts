import { describe, expect, it } from "vitest";
import { PROVIDER_KINDS } from "../../shared/providers/presets";
import { createProviderRegistry } from "./registry";

describe("provider registry", () => {
  it("has a preset with a tester for every shared provider kind", () => {
    const registry = createProviderRegistry();
    expect(registry.list().map((p) => p.kind)).toEqual([...PROVIDER_KINDS]);
    for (const kind of PROVIDER_KINDS) expect(typeof registry.get(kind).createTester).toBe("function");
  });
});

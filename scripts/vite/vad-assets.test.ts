import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VAD_FILES, VAD_VERSION } from "./vad-assets";

describe("voice activity detector assets (S19)", () => {
  it("every served file exists and fits Workers static assets (25 MiB per file)", () => {
    expect(VAD_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    for (const [name, file] of Object.entries(VAD_FILES)) {
      const size = statSync(file).size;
      expect(size, name).toBeGreaterThan(1000);
      expect(size, name).toBeLessThan(25 * 1024 * 1024);
    }
  });

  it("_headers caches the versioned path for a year", () => {
    const headers = readFileSync("public/_headers", "utf8");
    expect(headers).toMatch(/^\/vad\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m);
  });
});

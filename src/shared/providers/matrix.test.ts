import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderCapability } from "./presets";

// The roadmap's "Provider & Engine Matrix" is the target the site's Providers page shows. This keeps
// it in step with the presets the code actually ships (S33).
const roadmap = readFileSync(resolve(import.meta.dirname, "../../../docs/PRODUCT_ROADMAP.md"), "utf8");
const start = roadmap.indexOf("| Provider / Engine |");
const lines = roadmap
  .slice(start)
  .split("\n")
  .filter((l) => l.startsWith("|"));
const header = lines[0]
  .split("|")
  .slice(1, -1)
  .map((c) => c.trim());
const rows = new Map(
  lines.slice(2).map((l) => {
    const cells = l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    return [cells[0], Object.fromEntries(header.map((h, i) => [h, cells[i]]))] as const;
  }),
);
const ROW: Record<string, string> = { custom: "Custom API" };
const COLUMN: Record<ProviderCapability, string> = { chat: "Chat", models: "Models list", stt: "STT", tts: "TTS" };

describe("provider matrix vs presets (S33)", () => {
  for (const kind of PROVIDER_KINDS) {
    const preset = PROVIDER_PRESETS[kind];
    it(`${kind}: the roadmap row matches the preset`, () => {
      const row = rows.get(ROW[kind] ?? preset.label);
      expect(row, `no matrix row for ${preset.label}`).toBeDefined();
      for (const cap of Object.keys(COLUMN) as ProviderCapability[]) {
        const cell = row?.[COLUMN[cap]] ?? "";
        const promised = cell.startsWith("✅") || (cap === "models" && cell === "optional");
        if (promised) expect(preset.capabilities, `${kind} ${cap}`).toContain(cap);
        if (preset.capabilities.includes(cap)) expect(cell, `${kind} ${cap}`).not.toBe("—");
      }
      expect(row?.Transport.includes("browser"), `${kind} transport`).toBe(preset.transports.includes("browser"));
    });
  }
});

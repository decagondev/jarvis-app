import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ortSharedWasm, VAD_FILES, VAD_VERSION } from "./vad-assets";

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

describe("wake word assets (S21)", () => {
  const MODELS: Record<string, string> = {
    "melspectrogram.onnx": "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f",
    "embedding_model.onnx": "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f",
    "hey_jarvis_v0.1.onnx": "94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb",
  };

  it("ships the openWakeWord release models unchanged, with their licence note, cached for a year", () => {
    for (const [name, sha] of Object.entries(MODELS)) {
      const bytes = readFileSync(`public/wake/v0.5.1/${name}`);
      expect(createHash("sha256").update(bytes).digest("hex"), name).toBe(sha);
    }
    expect(readFileSync("public/wake/v0.5.1/README.md", "utf8")).toMatch(/NonCommercial-ShareAlike 4\.0/);
    expect(readFileSync("public/_headers", "utf8")).toMatch(
      /^\/wake\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m,
    );
  });

  it("the worker's ONNX runtime reuses the /vad/ WebAssembly instead of emitting a second copy", () => {
    const plugin = ortSharedWasm();
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    const src =
      'a=new URL("ort-wasm-simd-threaded.wasm",import.meta.url).href;b=new URL(`ort-wasm-simd-threaded.wasm`, import.meta.url)';
    const out = transform(src, "/x/node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs");
    expect(out?.code).not.toContain("import.meta.url");
    expect(out?.code.match(/self\.location\.href/g)).toHaveLength(2);
    expect(transform(src, "/x/src/client/app.ts")).toBeNull();
    // The real bundle still has the pattern, so the transform keeps working after upgrades.
    const real = readFileSync("node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs", "utf8");
    const patched = transform(real, "/x/node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs");
    expect(patched).not.toBeNull();
    expect(patched?.code).not.toMatch(/new URL\("ort-wasm-simd-threaded\.wasm",\s*import\.meta\.url\)/);
  });
});

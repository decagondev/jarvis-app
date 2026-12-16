// Serves the voice activity detector's assets (S19): the Silero model, its audio worklet and the ONNX runtime's
// WebAssembly. In dev they come straight from node_modules; in a build they are emitted under
// /vad/<version>/ so `public/_headers` can cache them for a year.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

const require = createRequire(import.meta.url);
const vadDir = path.dirname(require.resolve("@ricky0123/vad-web"));
// onnxruntime-web is vad-web's own dependency; resolve it from there.
const ortDir = path.join(path.dirname(createRequire(require.resolve("@ricky0123/vad-web")).resolve("onnxruntime-web")));

export const VAD_VERSION: string = JSON.parse(readFileSync(path.join(vadDir, "..", "package.json"), "utf8")).version;

/** Served file name → where it lives. Only what the single-threaded WebAssembly backend needs. */
export const VAD_FILES: Record<string, string> = {
  "silero_vad_v5.onnx": path.join(vadDir, "silero_vad_v5.onnx"),
  "vad.worklet.bundle.min.js": path.join(vadDir, "vad.worklet.bundle.min.js"),
  "ort-wasm-simd-threaded.wasm": path.join(ortDir, "ort-wasm-simd-threaded.wasm"),
  "ort-wasm-simd-threaded.mjs": path.join(ortDir, "ort-wasm-simd-threaded.mjs"),
};

const TYPES: Record<string, string> = {
  ".onnx": "application/octet-stream",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
};

export function vadAssets(): Plugin {
  const prefix = `/vad/${VAD_VERSION}/`;
  return {
    name: "jarvis-vad-assets",
    config: () => ({ define: { __VAD_VERSION__: JSON.stringify(VAD_VERSION) } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (!url.startsWith(prefix)) return next();
        const file = VAD_FILES[url.slice(prefix.length)];
        if (!file) return next();
        res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
        res.setHeader("cache-control", "public, max-age=31536000, immutable");
        res.end(readFileSync(file));
      });
    },
    applyToEnvironment: (env) => env.name === "client",
    generateBundle() {
      for (const [name, file] of Object.entries(VAD_FILES)) {
        this.emitFile({ type: "asset", fileName: `vad/${VAD_VERSION}/${name}`, source: readFileSync(file) });
      }
    },
  };
}

const WASM_URL = /new URL\((["'`])ort-wasm-simd-threaded\.wasm\1,\s*import\.meta\.url\)/g;

/**
 * S21: the wake word's Web Worker imports the ONNX runtime's ES module, whose fallback
 * `new URL("ort-wasm-simd-threaded.wasm", import.meta.url)` would make Vite emit a second 14.8 MB copy of the
 * WebAssembly. Jarvis always sets `wasmPaths` to the copy under /vad/<version>/, so the fallback is pointed
 * at the page instead and nothing extra is emitted.
 */
export function ortSharedWasm(): Plugin {
  return {
    name: "jarvis-ort-shared-wasm",
    enforce: "pre",
    transform(code, id) {
      if (!/onnxruntime-web[\\/]dist[\\/].+\.mjs$/.test(id.split("?")[0])) return null;
      if (!WASM_URL.test(code)) return null;
      WASM_URL.lastIndex = 0;
      return { code: code.replace(WASM_URL, 'new URL("ort-wasm-simd-threaded.wasm", self.location.href)'), map: null };
    },
  };
}

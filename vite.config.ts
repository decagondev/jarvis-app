import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { ortSharedWasm, vadAssets } from "./scripts/vite/vad-assets";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), vadAssets()],
  // The wake word's Web Worker (S21) loads the ONNX runtime on demand, which needs an ES module worker.
  worker: { format: "es", plugins: () => [ortSharedWasm()] },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src/client"),
      "@shared": path.resolve(import.meta.dirname, "./src/shared"),
    },
  },
});

import path from "node:path";
import { defineConfig } from "vitest/config";

// Kept separate from vite.config.ts so tests never start the Cloudflare plugin.
// Worker and shared tests run in Node (D1 is simulated with node:sqlite); client tests opt into jsdom
// with a `// @vitest-environment jsdom` docblock.
export default defineConfig({
  define: { __VAD_VERSION__: JSON.stringify("test") },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src/client"),
      "@shared": path.resolve(import.meta.dirname, "./src/shared"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.{ts,mjs}"],
  },
});

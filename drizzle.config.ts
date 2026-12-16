import { defineConfig } from "drizzle-kit";

// Migrations are generated here and applied by Wrangler (`pnpm db:migrate:local` / `db:migrate:remote`),
// which reads the same folder through `migrations_dir` in wrangler.jsonc.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/worker/db/schema.ts",
  out: "./drizzle/migrations",
});

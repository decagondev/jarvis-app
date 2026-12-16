import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { TestD1Database } from "./d1-sqlite";

const DIR = path.resolve(import.meta.dirname, "../../../drizzle/migrations");

/** Migration files in the order Wrangler applies them (file name order). */
export function listMigrations(): string[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

/** Applies every migration to a test database, as `wrangler d1 migrations apply` would. Returns the count. */
export async function applyMigrations(db: TestD1Database): Promise<number> {
  const files = listMigrations();
  for (const file of files) {
    const sql = readFileSync(path.join(DIR, file), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) db.sqlite.exec(statement);
    }
  }
  return files.length;
}

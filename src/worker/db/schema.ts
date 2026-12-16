// Drizzle schema for D1. Conventions (docs/ARCHITECTURE.md §7): TEXT nanoid ids, integer-millisecond
// timestamps, snake_case columns, user-owned tables cascade on user delete. Tables arrive with their slices.
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Instance-wide settings owned by the operator (e.g. whether sign-up is open), as key/value pairs. */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { createTestD1 } from "../test-utils/d1-sqlite";
import { applyMigrations, listMigrations } from "../test-utils/migrations";
import * as schema from "./schema";

const tables: SQLiteTable[] = Object.values(schema).filter((v) => is(v, SQLiteTable));

describe("D1 migrations (S02)", () => {
  it("has at least one migration, applied in journal order", () => {
    expect(listMigrations().length).toBeGreaterThan(0);
  });

  it("applies every migration cleanly to an empty database", async () => {
    const db = createTestD1();
    try {
      await expect(applyMigrations(db)).resolves.toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  it("produces exactly the tables and columns the Drizzle schema declares (no drift)", async () => {
    const db = createTestD1();
    try {
      await applyMigrations(db);
      const actualTables = db.sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_\\_%' ESCAPE '\\' ORDER BY name",
        )
        .all()
        .map((r) => (r as { name: string }).name);
      const expected = tables.map((t) => getTableConfig(t).name).sort();
      expect(actualTables).toEqual(expected);

      for (const table of tables) {
        const cfg = getTableConfig(table);
        const cols = db.sqlite.prepare(`PRAGMA table_info(${cfg.name})`).all() as {
          name: string;
          notnull: number;
          pk: number;
        }[];
        expect(cols.map((c) => c.name).sort(), `columns of ${cfg.name}`).toEqual(cfg.columns.map((c) => c.name).sort());
        for (const col of cfg.columns) {
          const actual = cols.find((c) => c.name === col.name)!;
          expect(Boolean(actual.notnull || actual.pk), `${cfg.name}.${col.name} NOT NULL`).toBe(col.notNull);
        }
      }
    } finally {
      db.close();
    }
  });

  it("stores and reads an app setting through Drizzle", async () => {
    const { drizzle } = await import("drizzle-orm/d1");
    const { eq } = await import("drizzle-orm");
    const d1 = createTestD1();
    try {
      await applyMigrations(d1);
      const db = drizzle(d1, { schema });
      await db.insert(schema.appSettings).values({ key: "signup_open", value: "true", updatedAt: new Date(0) });
      const row = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "signup_open")).get();
      expect(row).toMatchObject({ key: "signup_open", value: "true" });
      expect(row?.updatedAt.getTime()).toBe(0);
    } finally {
      d1.close();
    }
  });
});

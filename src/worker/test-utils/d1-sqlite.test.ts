import { describe, expect, it } from "vitest";
import { createFailingD1, createTestD1 } from "./d1-sqlite";

describe("node:sqlite D1 test harness", () => {
  it("runs real SQL through the D1 prepared-statement API", async () => {
    const db = createTestD1("CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL);");
    try {
      await db.prepare("INSERT INTO notes (id, body) VALUES (?, ?)").bind("n1", "hello").run();
      const row = await db.prepare("SELECT body FROM notes WHERE id = ?").bind("n1").first<{ body: string }>();
      expect(row?.body).toBe("hello");
      expect(await db.prepare("SELECT body FROM notes WHERE id = ?").bind("n1").first("body")).toBe("hello");
    } finally {
      db.close();
    }
  });

  it("enforces foreign keys like production D1", async () => {
    const db = createTestD1(`
      CREATE TABLE parents (id TEXT PRIMARY KEY);
      CREATE TABLE children (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parents(id) ON DELETE CASCADE);
    `);
    try {
      await expect(db.prepare("INSERT INTO children (id, parent_id) VALUES ('c1', 'missing')").run()).rejects.toThrow(
        /FOREIGN KEY/i,
      );
    } finally {
      db.close();
    }
  });

  it("rolls back a whole batch when one statement fails", async () => {
    const db = createTestD1("CREATE TABLE t (id TEXT PRIMARY KEY);");
    try {
      await expect(
        db.batch([db.prepare("INSERT INTO t (id) VALUES ('a')"), db.prepare("INSERT INTO t (id) VALUES ('a')")]),
      ).rejects.toThrow();
      const count = await db.prepare("SELECT COUNT(*) AS n FROM t").first<number>("n");
      expect(count).toBe(0);
    } finally {
      db.close();
    }
  });

  it("returns positional rows from raw(), keeping duplicate column names distinct", async () => {
    const db = createTestD1();
    try {
      const rows = await db.prepare("SELECT 'a' AS title, 'b' AS title").raw();
      expect(rows).toEqual([["a", "b"]]);
    } finally {
      db.close();
    }
  });

  it("provides a failing D1 whose every call rejects (fault injection)", async () => {
    const db = createFailingD1("binding offline");
    await expect(db.prepare("SELECT 1").run()).rejects.toThrow("binding offline");
    await expect(db.prepare("SELECT 1").bind(1).first()).rejects.toThrow("binding offline");
    await expect(db.batch([])).rejects.toThrow("binding offline");
  });
});

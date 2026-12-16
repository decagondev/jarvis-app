// In-memory D1 for tests: real SQLite (Node's built-in node:sqlite) behind the D1 API, so queries,
// constraints and transactions behave like production without a native addon. Adapted from the
// Superboard harness, including its positional raw() fix.
import { DatabaseSync } from "node:sqlite";
import type { D1Database, D1ExecResult, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";

type SqlValue = string | number | bigint | Uint8Array | null;

function normalizeParam(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.getTime();
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  return JSON.stringify(value);
}

const emptyMeta = {
  duration: 0,
  size_after: 0,
  rows_read: 0,
  rows_written: 0,
  last_row_id: 0,
  changed_db: false,
  changes: 0,
};

class SqliteStatement {
  constructor(
    private readonly sqlite: DatabaseSync,
    private readonly query: string,
    private readonly params: SqlValue[] = [],
  ) {}

  bind(...values: unknown[]): SqliteStatement {
    return new SqliteStatement(this.sqlite, this.query, values.map(normalizeParam));
  }

  private returnsRows(): boolean {
    const q = this.query.trimStart().toUpperCase();
    return q.startsWith("SELECT") || q.startsWith("PRAGMA") || q.startsWith("WITH") || q.includes("RETURNING");
  }

  private execute<T>(): D1Result<T> {
    const stmt = this.sqlite.prepare(this.query);
    if (this.returnsRows()) {
      const rows = stmt.all(...this.params) as T[];
      return { results: rows, success: true, meta: { ...emptyMeta, rows_read: rows.length } };
    }
    const info = stmt.run(...this.params);
    const changes = Number(info.changes);
    return {
      results: [],
      success: true,
      meta: {
        ...emptyMeta,
        rows_written: changes,
        changes,
        changed_db: changes > 0,
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const row = this.execute<Record<string, unknown>>().results[0];
    if (!row) return null;
    return (colName ? (row[colName] ?? null) : row) as T | null;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.execute<T>();
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.execute<T>();
  }

  // Real D1 raw() is positional, so duplicate column names (e.g. a join selecting two `title`s) stay distinct.
  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[] | [string[], ...T[]]> {
    const stmt = this.sqlite.prepare(this.query);
    stmt.setReturnArrays(true);
    const rows = stmt.all(...this.params) as unknown as T[];
    if (!options?.columnNames) return rows;
    return [stmt.columns().map((c) => c.name), ...rows];
  }
}

export interface TestD1Database extends D1Database {
  sqlite: DatabaseSync;
  close(): void;
}

/** An in-memory, SQLite-backed D1Database with foreign keys on, as in production D1. */
export function createTestD1(initSql?: string): TestD1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  if (initSql) sqlite.exec(initSql);

  const d1 = {
    sqlite,
    close: () => sqlite.close(),
    prepare: (query: string) => new SqliteStatement(sqlite, query),
    async batch<T = unknown>(statements: SqliteStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec("BEGIN");
      try {
        const results: D1Result<T>[] = [];
        for (const stmt of statements) results.push(await stmt.all<T>());
        sqlite.exec("COMMIT");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
    async exec(query: string): Promise<D1ExecResult> {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    withSession: () => d1,
    dump: async () => new ArrayBuffer(0),
  };
  return d1 as unknown as TestD1Database;
}

/** A D1Database whose every call rejects, for testing failure paths (fault injection). */
export function createFailingD1(message = "Simulated D1 failure"): D1Database {
  const fail = async () => {
    throw new Error(message);
  };
  const stmt = { bind: () => stmt, first: fail, run: fail, all: fail, raw: fail } as unknown as D1PreparedStatement;
  return {
    prepare: () => stmt,
    batch: fail,
    exec: fail,
    withSession: () => {
      throw new Error(message);
    },
    dump: fail,
  } as unknown as D1Database;
}

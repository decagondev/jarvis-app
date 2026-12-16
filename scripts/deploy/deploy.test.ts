import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script without type declarations
import { findDatabaseId, isPlaceholderId, parseDeployUrl, readDatabaseId, setDatabaseId } from "./deploy.mjs";

const JSONC = `{
  "name": "jarvis",
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "jarvis-db",
      // comment kept
      "database_id": "00000000-0000-0000-0000-000000000000",
      "migrations_dir": "drizzle/migrations"
    }
  ]
}`;

describe("deploy helpers", () => {
  it("finds a database id by name in `wrangler d1 list --json` output", () => {
    const list = [
      { uuid: "aaa", name: "other-db" },
      { uuid: "bbb", name: "jarvis-db" },
    ];
    expect(findDatabaseId(list, "jarvis-db")).toBe("bbb");
    expect(findDatabaseId(list, "missing")).toBeNull();
  });

  it("reads and replaces the database id without touching comments or other fields", () => {
    expect(readDatabaseId(JSONC, "jarvis-db")).toBe("00000000-0000-0000-0000-000000000000");
    const next = setDatabaseId(JSONC, "jarvis-db", "e341c9ca-9969-49e1-b89b-c5f11ebf1fff");
    expect(readDatabaseId(next, "jarvis-db")).toBe("e341c9ca-9969-49e1-b89b-c5f11ebf1fff");
    expect(next).toContain("// comment kept");
    expect(next).toContain('"migrations_dir": "drizzle/migrations"');
  });

  it("refuses to edit a config that has no block for the database", () => {
    expect(() => setDatabaseId(JSONC, "nope-db", "x")).toThrow(/nope-db/);
  });

  it("treats the all-zero id as a placeholder", () => {
    expect(isPlaceholderId("00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(isPlaceholderId("e341c9ca-9969-49e1-b89b-c5f11ebf1fff")).toBe(false);
    expect(isPlaceholderId(null)).toBe(true);
  });

  it("pulls the deployed workers.dev URL out of Wrangler's output", () => {
    const out =
      "Uploaded jarvis (3.1 sec)\nDeployed jarvis triggers (0.4 sec)\n  https://jarvis.someone.workers.dev\nCurrent Version ID: 123";
    expect(parseDeployUrl(out)).toBe("https://jarvis.someone.workers.dev");
    expect(parseDeployUrl("no url here")).toBeNull();
  });
});

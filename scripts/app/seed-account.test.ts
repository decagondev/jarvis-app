import { verifyPassword } from "better-auth/crypto";
import { describe, expect, it } from "vitest";
import { seedStatements } from "./seed-account.mjs";

describe("seed-account (closed sign-up audits)", () => {
  it("creates a user and a credential account whose password Better Auth accepts", async () => {
    const sql = await seedStatements("Audit-1@example.invalid", "correct-horse", "App O'Audit", 1000);
    expect(sql).toMatch(
      /^INSERT INTO user \(id, name, email, email_verified, created_at, updated_at\) VALUES \('[0-9a-f-]{36}', 'App O''Audit', 'audit-1@example\.invalid', 0, 1000, 1000\);/,
    );
    expect(sql).toContain(
      "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)",
    );
    const hash = /'credential', '[^']+', '([^']+)'/.exec(sql)?.[1] ?? "";
    expect(await verifyPassword({ hash, password: "correct-horse" })).toBe(true);
    expect(await verifyPassword({ hash, password: "wrong" })).toBe(false);
  });

  it.each(["owner@gmail.com", "x@example.invalid.com", "a b@example.invalid"])("refuses %s", async (email) => {
    await expect(seedStatements(email, "pw", "x")).rejects.toThrow(/example\.invalid/);
  });
});

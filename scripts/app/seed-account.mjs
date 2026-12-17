// Creates a throwaway account straight in D1, for audits of a deployment whose public sign-up is closed
// (SIGNUP_OPEN=false). The password is hashed with Better Auth's own function, so signing in works exactly
// as for a real account. Only `@example.invalid` addresses are accepted, so it can't create real accounts;
// delete them afterwards with the usual cleanup (DEPLOYMENT.md).
//
//   node scripts/app/seed-account.mjs --remote <email> <password> [name]
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";

const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** The SQL that creates a user with an email-and-password account. */
export async function seedStatements(email, password, name, now = Date.now()) {
  if (!/^[^@\s]+@example\.invalid$/i.test(email))
    throw new Error("seed-account only creates @example.invalid accounts");
  const userId = randomUUID();
  const hash = await hashPassword(password);
  return [
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (${sql(userId)}, ${sql(name)}, ${sql(email.toLowerCase())}, 0, ${now}, ${now});`,
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (${sql(randomUUID())}, ${sql(userId)}, 'credential', ${sql(userId)}, ${sql(hash)}, ${now}, ${now});`,
  ].join(" ");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [where, email, password, name = "App Audit"] = process.argv.slice(2);
  if (!["--remote", "--local"].includes(where) || !email || !password) {
    console.error("usage: seed-account.mjs --remote|--local <email> <password> [name]");
    process.exit(2);
  }
  // A file, not --command: a Windows shell would split the SQL into separate arguments.
  const dir = mkdtempSync(path.join(tmpdir(), "jarvis-seed-"));
  const file = path.join(dir, "seed.sql");
  writeFileSync(file, `${await seedStatements(email, password, name)}\n`);
  const res = spawnSync("npx", ["wrangler", "d1", "execute", "jarvis-db", where, "--file", file, "--yes"], {
    stdio: ["ignore", "ignore", "inherit"],
    shell: process.platform === "win32",
  });
  rmSync(dir, { recursive: true, force: true });
  if (res.status !== 0) process.exit(res.status ?? 1);
  console.log(`Seeded ${email} (${where.slice(2)}).`);
}

import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import app from "../../index";
import { createFailingD1, createTestD1 } from "../../test-utils/d1-sqlite";
import type { Bindings } from "../../types";

const envWith = (db: D1Database): Bindings => ({
  DB: db,
  BETTER_AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "https://jarvis.test",
});

describe("GET /api/health (S01)", () => {
  it("returns 200 with status ok and db connected when D1 answers", async () => {
    const db = createTestD1();
    try {
      const res = await app.request("/api/health", {}, envWith(db));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: string; db: string; timestamp: string };
      expect(body).toMatchObject({ status: "ok", db: "connected" });
      expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    } finally {
      db.close();
    }
  });

  it("returns 503 with db disconnected when D1 fails", async () => {
    const res = await app.request("/api/health", {}, envWith(createFailingD1("D1 binding offline")));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "error", db: "disconnected" });
  });

  it("never echoes the raw D1 error to the caller", async () => {
    const res = await app.request("/api/health", {}, envWith(createFailingD1("secret internal detail")));
    expect(await res.text()).not.toContain("secret internal detail");
  });

  it("uses the D1 binding of each request, with no state shared between requests (RISK-01)", async () => {
    const healthy = createTestD1();
    try {
      expect((await app.request("/api/health", {}, envWith(healthy))).status).toBe(200);
      expect((await app.request("/api/health", {}, envWith(createFailingD1()))).status).toBe(503);
      expect((await app.request("/api/health", {}, envWith(healthy))).status).toBe(200);
    } finally {
      healthy.close();
    }
  });

  it("stays public: answers without a session cookie (the deploy smoke test relies on it)", async () => {
    const db = createTestD1();
    try {
      const res = await app.request("/api/health", {}, envWith(db));
      expect(res.status).toBe(200);
    } finally {
      db.close();
    }
  });
});

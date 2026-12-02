import { describe, expect, it } from "vitest";
import { sanitizeConnectionUrl, withDbRetry, withQueryTimeout } from "../index";

describe("Database Pooler & Resilience Helpers", () => {
  it("enforces transaction pooler and short timeout params on port 6543 URLs", () => {
    const raw =
      "postgresql://postgres.ref:pass@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres";
    const sanitized = sanitizeConnectionUrl(raw);
    expect(sanitized).toContain("pgbouncer=true");
    expect(sanitized).toContain("connection_limit=5");
    expect(sanitized).toContain("pool_timeout=10");
    expect(sanitized).toContain("connect_timeout=10");
  });

  it("overrides high connection_limit and pool_timeout values", () => {
    const raw =
      "postgresql://user:pass@host:6543/postgres?pgbouncer=true&connection_limit=20&pool_timeout=30";
    const sanitized = sanitizeConnectionUrl(raw);
    expect(sanitized).toContain("connection_limit=5");
    expect(sanitized).toContain("pool_timeout=10");
  });

  it("rejects stalled queries with withQueryTimeout", async () => {
    await expect(
      withQueryTimeout(
        () => new Promise((resolve) => setTimeout(() => resolve("late"), 200)),
        25,
        "slow-query"
      )
    ).rejects.toThrow("[DB Timeout] slow-query exceeded 25ms");

    await expect(withQueryTimeout(async () => "fast", 200, "fast-query")).resolves.toBe("fast");
  });

  it("retries transient pooler errors but fails fast on non-transient errors", async () => {
    let attempts = 0;
    const result = await withDbRetry(async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error("FATAL: (ECHECKOUTRETRIES) failed to check out a connection");
      }
      return "ok";
    }, 2);
    expect(result).toBe("ok");
    expect(attempts).toBe(2);

    let nonTransientAttempts = 0;
    await expect(
      withDbRetry(async () => {
        nonTransientAttempts++;
        throw new Error("Unique constraint failed on the fields: (email)");
      }, 2)
    ).rejects.toThrow("Unique constraint failed");
    expect(nonTransientAttempts).toBe(1);
  });
});

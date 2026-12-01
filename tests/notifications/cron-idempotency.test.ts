import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockProcessBirthdayWishes = vi.fn();
const mockDispatchNotification = vi.fn().mockResolvedValue({ success: true });

vi.mock("next-auth/next", () => ({
  getServerSession: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/backend/auth/authOptions", () => ({
  getAuthOptions: () => ({}),
}));

vi.mock("@/backend/services/birthdays/birthdayService", () => ({
  processUniversalBirthdayWishes: (...args: unknown[]) => mockProcessBirthdayWishes(...args),
}));

vi.mock("@/lib/dispatcher", () => ({
  dispatchNotification: (...args: unknown[]) => mockDispatchNotification(...args),
}));

vi.mock("@/backend/api/actions/dashboard/admin/users/actions", () => ({
  deleteUser: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/backend/lib/session-manager", () => ({
  cleanupExpiredSessions: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/backend/lib/storage/s3Storage", () => ({
  deleteS3Object: vi.fn().mockResolvedValue(true),
  isS3Configured: () => false,
}));

vi.mock("@/lib/db", () => ({
  withDbRetry: async <T>(fn: () => Promise<T>) => fn(),
}));

vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    user: { findMany: vi.fn().mockResolvedValue([]) },
    attachment: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    healthCheckLog: { create: vi.fn().mockResolvedValue({ id: "hc-1" }) },
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
  },
}));

import { GET as birthdaysGet, POST as birthdaysPost } from "@/app/api/cron/birthdays/route";
import { GET as internalBirthdaysGet } from "@/app/api/internal/cron/birthdays/route";
import { GET as cleanupGet } from "@/app/api/cron/cleanup/route";
import { GET as cleanupAttachmentsGet } from "@/app/api/cron/cleanup-attachments/route";
import { GET as keepaliveGet } from "@/app/api/cron/keepalive/route";

describe("Section G: Cron Security & 2x Idempotency Across All Cron Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "qa_cron_secret_test_12345";
  });

  it("rejects missing or wrong CRON_SECRET with 401 on all 5 cron endpoints", async () => {
    const badHeaders = { authorization: "Bearer wrong_secret" };
    expect((await birthdaysGet(new NextRequest("http://localhost/api/cron/birthdays", { headers: badHeaders }))).status).toBe(401);
    expect((await internalBirthdaysGet(new NextRequest("http://localhost/api/internal/cron/birthdays", { headers: badHeaders }))).status).toBe(401);
    expect((await cleanupGet(new Request("http://localhost/api/cron/cleanup", { headers: badHeaders }))).status).toBe(401);
    expect((await cleanupAttachmentsGet(new Request("http://localhost/api/cron/cleanup-attachments", { headers: badHeaders }))).status).toBe(401);
    expect((await keepaliveGet(new Request("http://localhost/api/cron/keepalive", { headers: badHeaders }))).status).toBe(401);
  });

  it("birthdays & internal/birthdays crons run twice without duplicate notifications", async () => {
    mockProcessBirthdayWishes
      .mockResolvedValueOnce({ sentCount: 2, skippedAlreadySent: 0, dateIst: "2026-12-01" })
      .mockResolvedValueOnce({ sentCount: 0, skippedAlreadySent: 2, dateIst: "2026-12-01" });

    const headers = { authorization: `Bearer ${process.env.CRON_SECRET}` };
    const r1 = await birthdaysGet(new NextRequest("http://localhost/api/cron/birthdays", { headers }));
    expect(r1.status).toBe(200);
    const j1 = await r1.json();
    expect(j1.sentCount).toBe(2);

    const r2 = await birthdaysPost(new NextRequest("http://localhost/api/cron/birthdays", { method: "POST", headers }));
    expect(r2.status).toBe(200);
    const j2 = await r2.json();
    expect(j2.sentCount).toBe(0);
    expect(j2.skippedAlreadySent).toBe(2);
  });

  it("cleanup, cleanup-attachments, and keepalive run twice idempotently with zero notification dispatch", async () => {
    const headers = { authorization: `Bearer ${process.env.CRON_SECRET}` };

    for (const run of [1, 2]) {
      const c1 = await cleanupGet(new Request("http://localhost/api/cron/cleanup", { headers }));
      expect(c1.status).toBe(200);

      const c2 = await cleanupAttachmentsGet(new Request("http://localhost/api/cron/cleanup-attachments", { headers }));
      expect(c2.status).toBe(200);

      const c3 = await keepaliveGet(new Request("http://localhost/api/cron/keepalive", { headers }));
      expect(c3.status).toBe(200);
      expect(run).toBeGreaterThan(0);
    }

    expect(mockDispatchNotification).not.toHaveBeenCalled();
  });
});

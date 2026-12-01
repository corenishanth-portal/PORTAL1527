import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockGetServerSession = vi.fn();
const mockGetToken = vi.fn();

vi.mock("next-auth/next", () => ({
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));

vi.mock("next-auth/jwt", () => ({
  getToken: (...args: unknown[]) => mockGetToken(...args),
}));

vi.mock("@/backend/auth/authOptions", () => ({
  getAuthOptions: () => ({}),
}));

vi.mock("@/lib/db", () => ({
  withDbRetry: async <T>(fn: () => Promise<T>) => fn(),
}));

const mockUserFindUnique = vi.fn();
const mockPrefFindUnique = vi.fn();
const mockNotifFindMany = vi.fn();
const mockNotifCount = vi.fn();
const mockNotifFindFirst = vi.fn();
const mockNotifUpdateMany = vi.fn();

vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    user: { findUnique: (...args: unknown[]) => mockUserFindUnique(...args) },
    notificationPreference: { findUnique: (...args: unknown[]) => mockPrefFindUnique(...args) },
    notification: {
      findMany: (...args: unknown[]) => mockNotifFindMany(...args),
      count: (...args: unknown[]) => mockNotifCount(...args),
      findFirst: (...args: unknown[]) => mockNotifFindFirst(...args),
      updateMany: (...args: unknown[]) => mockNotifUpdateMany(...args),
    },
  },
}));

import { GET as popupGet } from "@/app/api/notifications/popup/route";
import { POST as popupAckPost } from "@/app/api/notifications/popup/ack/route";
import { PopupAckRetryQueue, formatIstTimestamp, isPopupEligiblePath } from "@/frontend/lib/notifications/popupSync";

describe("New Notifications Pop-up API & Helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerSession.mockResolvedValue({ user: { id: "user-1", role: "PARENT" } });
    mockGetToken.mockResolvedValue(null);
    mockUserFindUnique.mockResolvedValue({ id: "user-1", status: "ACTIVE", notificationsEnabled: true });
    mockPrefFindUnique.mockResolvedValue(null);
    mockNotifFindFirst.mockResolvedValue(null);
    mockNotifUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("returns 401 when unauthenticated on GET /popup and POST /popup/ack", async () => {
    mockGetServerSession.mockResolvedValue(null);
    const g = await popupGet(new NextRequest("http://localhost/api/notifications/popup?userId=other-user"));
    expect(g.status).toBe(401);

    const p = await popupAckPost(
      new NextRequest("http://localhost/api/notifications/popup/ack", {
        method: "POST",
        body: JSON.stringify({ ids: ["n1"], userId: "other-user" }),
      })
    );
    expect(p.status).toBe(401);
  });

  it("ignores query.userId and queries only session user unseen items", async () => {
    mockNotifFindMany.mockResolvedValueOnce([
      {
        id: "n1",
        title: "Hello",
        content: "World",
        body: null,
        type: "ANNOUNCEMENT",
        category: "GENERAL",
        priority: "NORMAL",
        link: "/dashboard",
        isRead: false,
        createdAt: new Date("2026-12-01T10:00:00.000Z"),
      },
    ]);
    mockNotifCount.mockResolvedValueOnce(1);

    const res = await popupGet(new NextRequest("http://localhost/api/notifications/popup?userId=attacker-target"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.items).toHaveLength(1);
    expect(mockNotifFindMany.mock.calls[0][0].where.userId).toBe("user-1");
    expect(mockNotifFindMany.mock.calls[0][0].where.popupSeenAt).toBeNull();
  });

  it("rejects cross-user ack with 403 (IDOR) and huge ID list (>100) with 400", async () => {
    mockNotifFindFirst.mockResolvedValueOnce({ id: "foreign-1" });
    const resIdor = await popupAckPost(
      new NextRequest("http://localhost/api/notifications/popup/ack", {
        method: "POST",
        body: JSON.stringify({ ids: ["foreign-1"], userId: "other-user" }),
      })
    );
    expect(resIdor.status).toBe(403);
    expect(mockNotifUpdateMany).not.toHaveBeenCalled();

    const tooManyIds = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    const resHuge = await popupAckPost(
      new NextRequest("http://localhost/api/notifications/popup/ack", {
        method: "POST",
        body: JSON.stringify({ ids: tooManyIds }),
      })
    );
    expect(resHuge.status).toBe(400);
  });

  it("ack is idempotent and concurrent acks from 2 devices do not error or double-count", async () => {
    mockNotifUpdateMany.mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 0 });
    const req1 = new NextRequest("http://localhost/api/notifications/popup/ack", {
      method: "POST",
      body: JSON.stringify({ ids: ["n1", "n2"] }),
    });
    const req2 = new NextRequest("http://localhost/api/notifications/popup/ack", {
      method: "POST",
      body: JSON.stringify({ ids: ["n1", "n2"] }),
    });
    const [r1, r2] = await Promise.all([popupAckPost(req1), popupAckPost(req2)]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const j1 = await r1.json();
    const j2 = await r2.json();
    expect(j1.acknowledgedCount + j2.acknowledgedCount).toBe(2);
  });

  it("cursor pagination across 200 items with tied timestamps returns all 200 exactly once", async () => {
    const tiedDate = new Date("2026-12-01T10:00:00.000Z");
    const dataset = Array.from({ length: 200 }, (_, i) => ({
      id: `n-${String(i).padStart(4, "0")}`,
      title: `Title ${i}`,
      content: `Body ${i}`,
      body: null,
      type: "ANNOUNCEMENT",
      category: "GENERAL",
      priority: "NORMAL",
      link: "/notifications",
      isRead: false,
      createdAt: i < 50 ? tiedDate : new Date(tiedDate.getTime() + i * 1000),
    }));

    mockNotifFindMany.mockImplementation(async (args: any) => {
      let filtered = [...dataset];
      const orClause = args.where?.OR;
      if (Array.isArray(orClause)) {
        const gtDate = orClause[0]?.createdAt?.gt as Date;
        const eqDate = orClause[1]?.createdAt as Date;
        const gtId = orClause[1]?.id?.gt as string;
        filtered = filtered.filter(
          (row) => row.createdAt > gtDate || (row.createdAt.getTime() === eqDate.getTime() && row.id > gtId)
        );
      }
      return filtered.slice(0, args.take);
    });
    mockNotifCount.mockResolvedValue(200);

    const seenIds: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const url = cursor
        ? `http://localhost/api/notifications/popup?limit=25&cursor=${encodeURIComponent(cursor)}`
        : "http://localhost/api/notifications/popup?limit=25";
      const res = await popupGet(new NextRequest(url));
      expect(res.status).toBe(200);
      const json = await res.json();
      for (const item of json.items) seenIds.push(item.id);
      cursor = json.nextCursor;
      if (!cursor) break;
    }

    expect(seenIds).toHaveLength(200);
    expect(new Set(seenIds).size).toBe(200);
  });

  it("respects disabled/muted NotificationPreference", async () => {
    mockUserFindUnique.mockResolvedValueOnce({ id: "user-1", status: "ACTIVE", notificationsEnabled: false });
    const r = await popupGet(new NextRequest("http://localhost/api/notifications/popup"));
    const j = await r.json();
    expect(j.items).toEqual([]);
    expect(j.totalUnseen).toBe(0);
    expect(mockNotifFindMany).not.toHaveBeenCalled();
  });

  it("PopupAckRetryQueue retries failed acks and formatIstTimestamp / isPopupEligiblePath work", async () => {
    const ackFn = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const q = new PopupAckRetryQueue(ackFn);
    q.enqueue(["a1", "a2"]);
    expect(await q.flush()).toBe(false);
    expect(q.getPendingCount()).toBe(2);
    expect(await q.flush()).toBe(true);
    expect(q.getPendingCount()).toBe(0);
    q.destroy();

    expect(isPopupEligiblePath("/login")).toBe(false);
    expect(isPopupEligiblePath("/login/admin")).toBe(false);
    expect(isPopupEligiblePath("/dashboard/parent")).toBe(true);
    expect(isPopupEligiblePath("/notifications")).toBe(true);
    expect(formatIstTimestamp("2026-12-01T10:00:00.000Z")).toContain("pm");
  });
});

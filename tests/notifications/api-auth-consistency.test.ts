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

vi.mock("@/backend/services/stats", () => ({
  getAdminDashboardSummary: vi.fn().mockResolvedValue({ students: { activeStudents: 0 }, classes: { totalSections: 0 } }),
  getUnreadNotificationStats: vi.fn().mockResolvedValue({
    unreadCount: 0,
    hasBusAlert: false,
    messageCount: 0,
    notificationCount: 0,
    busAlertCount: 0,
  }),
  getClassCounts: vi.fn().mockResolvedValue(0),
  getTotalStudents: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    parent: { findUnique: vi.fn().mockResolvedValue(null) },
    bus: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

vi.mock("@/lib/db", () => ({
  withDbRetry: async <T>(fn: () => Promise<T>) => fn(),
}));

vi.mock("@/lib/dispatcher", () => ({
  dispatchNotification: vi.fn().mockResolvedValue({ success: true }),
  processNotificationOutbox: vi.fn().mockResolvedValue({ processed: 0 }),
  retryDeadLetters: vi.fn().mockResolvedValue({ count: 0 }),
}));

vi.mock("@/backend/services/push/oneSignalService", () => ({
  ONESIGNAL_APP_ID: "",
}));

import { requireSession, requireRole } from "@/lib/auth/routeAuth";
import { GET as bootstrapGet } from "@/app/api/bootstrap/route";
import { POST as pushSendPost } from "@/app/api/push/send/route";
import { POST as pushDiagnosticsPost } from "@/app/api/push/diagnostics/route";

describe("AUTH-AUDIT: Shared routeAuth helper & API auth consistency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerSession.mockResolvedValue(null);
    mockGetToken.mockResolvedValue(null);
  });

  it("requireSession returns 401 with requestId when unauthenticated", async () => {
    const req = new NextRequest("http://localhost:3000/api/bootstrap");
    const res = await requireSession(req);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(401);
      const body = await res.response.json();
      expect(body.ok).toBe(false);
      expect(body.error).toBe("Unauthorized");
      expect(typeof body.requestId).toBe("string");
    }
  });

  it("requireSession rejects revoked JWT tokens when no session exists", async () => {
    mockGetToken.mockResolvedValue({ id: "user-1", role: "ADMIN", isRevoked: true });
    const req = new NextRequest("http://localhost:3000/api/bootstrap");
    const res = await requireSession(req);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(401);
    }
  });

  it("requireSession succeeds with NextAuth session even if getToken returns null", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "user-1", role: "parent" } });
    const req = new NextRequest("http://localhost:3000/api/bootstrap");
    const res = await requireSession(req);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user.id).toBe("user-1");
      expect(res.user.role).toBe("PARENT");
    }
  });

  it("requireRole returns 403 when caller role is not in allowedRoles", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "parent-1", role: "PARENT" } });
    const req = new NextRequest("http://localhost:3000/api/push/send", { method: "POST" });
    const res = await requireRole(["ADMIN", "TEACHER"], req);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(403);
      const body = await res.response.json();
      expect(body.ok).toBe(false);
      expect(body.error).toBe("Forbidden");
      expect(typeof body.requestId).toBe("string");
    }
  });

  it("GET /api/bootstrap returns 401 when unauthenticated and 200 with session fallback when getToken is null", async () => {
    const reqUnauth = new NextRequest("http://localhost:3000/api/bootstrap");
    const resUnauth = await bootstrapGet(reqUnauth);
    expect(resUnauth.status).toBe(401);

    mockGetServerSession.mockResolvedValue({ user: { id: "teacher-1", role: "TEACHER" } });
    const reqAuth = new NextRequest("http://localhost:3000/api/bootstrap");
    const resAuth = await bootstrapGet(reqAuth);
    expect(resAuth.status).toBe(200);
  });

  it("POST /api/push/send returns 401 unauth and 403 for PARENT", async () => {
    const reqUnauth = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      body: JSON.stringify({ title: "Hi", body: "World" }),
    });
    const resUnauth = await pushSendPost(reqUnauth);
    expect(resUnauth.status).toBe(401);

    mockGetServerSession.mockResolvedValue({ user: { id: "parent-1", role: "PARENT" } });
    const reqParent = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      body: JSON.stringify({ title: "Hi", body: "World" }),
    });
    const resParent = await pushSendPost(reqParent);
    expect(resParent.status).toBe(403);
  });

  it("POST /api/push/diagnostics returns 401 unauth and 403 for TEACHER", async () => {
    const reqUnauth = new Request("http://localhost:3000/api/push/diagnostics", {
      method: "POST",
      body: JSON.stringify({ action: "prune_dead" }),
    });
    const resUnauth = await pushDiagnosticsPost(reqUnauth);
    expect(resUnauth.status).toBe(401);

    mockGetServerSession.mockResolvedValue({ user: { id: "teacher-1", role: "TEACHER" } });
    const reqTeacher = new Request("http://localhost:3000/api/push/diagnostics", {
      method: "POST",
      body: JSON.stringify({ action: "prune_dead" }),
    });
    const resTeacher = await pushDiagnosticsPost(reqTeacher);
    expect(resTeacher.status).toBe(403);
  });
});

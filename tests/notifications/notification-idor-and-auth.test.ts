import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetServerSession,
  mockGetToken,
  mockNotifUpdateMany,
  mockNotifFindUnique,
  mockNotifUpdate,
  mockNotifDelete,
  mockGetUnreadStats,
  mockPushUpdateMany,
  mockPushFindUnique,
  mockPushUpsert,
  mockRegisterDevice,
} = vi.hoisted(() => ({
  mockGetServerSession: vi.fn(),
  mockGetToken: vi.fn(),
  mockNotifUpdateMany: vi.fn(async () => ({ count: 1 })),
  mockNotifFindUnique: vi.fn(async () => ({ id: "victim-notif-1", userId: "victim-user-id" })),
  mockNotifUpdate: vi.fn(async () => ({ id: "victim-notif-1", isRead: true })),
  mockNotifDelete: vi.fn(async () => ({ id: "victim-notif-1" })),
  mockGetUnreadStats: vi.fn(async () => ({
    unreadCount: 3,
    hasBusAlert: false,
    messageCount: 1,
    notificationCount: 2,
    busAlertCount: 0,
  })),
  mockPushUpdateMany: vi.fn(async () => ({ count: 1 })),
  mockPushFindUnique: vi.fn(async () => null),
  mockPushUpsert: vi.fn(async () => ({ id: "sub_1", userId: "victim", platform: "Web", deviceName: "Test" })),
  mockRegisterDevice: vi.fn(async () => ({ id: "reg_1" })),
}));

vi.mock("next-auth/next", () => ({ getServerSession: mockGetServerSession }));
vi.mock("next-auth/jwt", () => ({ getToken: mockGetToken }));
vi.mock("@/backend/auth/authOptions", () => ({ getAuthOptions: () => ({}) }));
vi.mock("@/backend/api/actions/notifications/unifiedNotificationActions", () => ({
  invalidateUserNotifCache: vi.fn(async () => {}),
}));
vi.mock("@/backend/services/stats", () => ({
  invalidateAllStatsCaches: vi.fn(async () => {}),
  getUnreadNotificationStats: mockGetUnreadStats,
}));
vi.mock("@/backend/services/push/nativePushDispatcher", () => ({
  registerDevicePushSubscription: mockRegisterDevice,
}));
vi.mock("@/backend/services/push/webPushService", () => ({
  getVapidPublicKey: () => "test-vapid-key",
}));
vi.mock("@/lib/db", () => ({
  withDbRetry: async (fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => ({ id: "victim-user-id" })) },
    notification: {
      updateMany: mockNotifUpdateMany,
      findUnique: mockNotifFindUnique,
      update: mockNotifUpdate,
      delete: mockNotifDelete,
    },
    pushSubscription: {
      updateMany: mockPushUpdateMany,
      findUnique: mockPushFindUnique,
      upsert: mockPushUpsert,
    },
  },
}));

import { POST as markReadPost } from "@/app/api/notifications/mark-read/route";
import { PATCH as readByIdPatch } from "@/app/api/notifications/[id]/read/route";
import { DELETE as deleteById } from "@/app/api/notifications/[id]/route";
import { GET as unreadCountGet } from "@/app/api/notifications/unread-count/route";
import { POST as pushSubscribePost } from "@/app/api/push/subscribe/route";
import { POST as notifRegisterPost } from "@/app/api/notifications/register/route";
import { POST as pushUnsubscribePost } from "@/app/api/push/unsubscribe/route";
import { POST as frontendPushSubscribePost } from "@/frontend/app/api/notifications/push/subscribe/route";

describe("Notification API IDOR & Authentication Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerSession.mockResolvedValue(null);
    mockGetToken.mockResolvedValue(null);
  });

  it("NOTIF-001: POST /api/notifications/mark-read rejects unauthenticated callers with 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/notifications/mark-read", {
      method: "POST",
      body: JSON.stringify({ notificationId: "victim-notif-1" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await markReadPost(req);
    expect(res.status).toBe(401);
    expect(mockNotifUpdateMany).not.toHaveBeenCalled();
  });

  it("NOTIF-002a: POST /api/push/subscribe rejects unauthenticated or cross-user body.userId registration with 401/403", async () => {
    const req = new NextRequest("http://localhost:3000/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        userId: "victim-user-id",
        endpoint: "https://attacker.example/push/123",
        keys: { p256dh: "p256", auth: "auth" },
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await pushSubscribePost(req);
    expect(res.status).toBe(401);
    expect(mockPushUpsert).not.toHaveBeenCalled();
  });

  it("NOTIF-002b: POST /api/notifications/push/subscribe rejects unauthenticated or cross-user body.userId with 401/403", async () => {
    const req = new NextRequest("http://localhost:3000/api/notifications/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        userId: "victim-user-id",
        endpoint: "https://attacker.example/push/123",
        keys: { p256dh: "p256", auth: "auth" },
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await frontendPushSubscribePost(req);
    expect(res.status).toBe(401);
    expect(mockPushUpsert).not.toHaveBeenCalled();
  });

  it("NOTIF-002c: authenticated user cannot register a push token for another userId via body.userId", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "attacker-user-id", role: "PARENT" } });
    const req = new NextRequest("http://localhost:3000/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        userId: "victim-user-id",
        endpoint: "https://attacker.example/push/123",
        keys: { p256dh: "p256", auth: "auth" },
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await pushSubscribePost(req);
    expect(res.status).toBe(403);
    expect(mockPushUpsert).not.toHaveBeenCalled();
  });

  it("NOTIF-003: POST /api/notifications/register rejects unauthenticated or cross-user body.userId", async () => {
    const req = new NextRequest("http://localhost:3000/api/notifications/register", {
      method: "POST",
      body: JSON.stringify({
        userId: "victim-user-id",
        endpoint: "https://attacker.example/push/123",
        keys: { p256dh: "p256", auth: "auth" },
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await notifRegisterPost(req);
    expect(res.status).toBe(401);
    expect(mockRegisterDevice).not.toHaveBeenCalled();
  });

  it("NOTIF-004: POST /api/push/unsubscribe rejects unauthenticated callers with 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/push/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint: "https://victim.example/push/123" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await pushUnsubscribePost(req);
    expect(res.status).toBe(401);
    expect(mockPushUpdateMany).not.toHaveBeenCalled();
  });

  it("NOTIF-001b: cross-user mark-read scopes updateMany to authenticated userId only", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "attacker-user-id", role: "PARENT" } });
    const req = new NextRequest("http://localhost:3000/api/notifications/mark-read", {
      method: "POST",
      body: JSON.stringify({ notificationId: "victim-notif-1" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await markReadPost(req);
    expect(res.status).toBe(200);
    expect(mockNotifUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "victim-notif-1", userId: "attacker-user-id" },
      })
    );
  });

  it("NOTIF-001c: cross-user PATCH /api/notifications/[id]/read and DELETE /api/notifications/[id] return 403", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "attacker-user-id", role: "PARENT" } });
    const patchRes = await readByIdPatch(
      new NextRequest("http://localhost:3000/api/notifications/victim-notif-1/read", { method: "PATCH" }),
      { params: Promise.resolve({ id: "victim-notif-1" }) }
    );
    expect(patchRes.status).toBe(403);
    expect(mockNotifUpdate).not.toHaveBeenCalled();

    const delRes = await deleteById(
      new NextRequest("http://localhost:3000/api/notifications/victim-notif-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "victim-notif-1" }) }
    );
    expect(delRes.status).toBe(403);
    expect(mockNotifDelete).not.toHaveBeenCalled();
  });

  it("NOTIF-005: GET /api/notifications/unread-count accepts valid NextAuth session when getToken returns null, and rejects unauth with 401", async () => {
    const unauthRes = await unreadCountGet(new NextRequest("http://localhost:3000/api/notifications/unread-count"));
    expect(unauthRes.status).toBe(401);

    mockGetToken.mockResolvedValue(null);
    mockGetServerSession.mockResolvedValue({ user: { id: "valid-user-1", role: "PARENT" } });
    const okRes = await unreadCountGet(new NextRequest("http://localhost:3000/api/notifications/unread-count"));
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.unreadCount).toBe(3);
  });
});

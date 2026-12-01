import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockSendEachForMulticast, mockDeleteMany } = vi.hoisted(() => ({
  mockSendEachForMulticast: vi.fn(),
  mockDeleteMany: vi.fn(async () => ({ count: 1 })),
}));

vi.mock("server-only", () => ({}));
vi.mock("firebase-admin/app", () => ({
  initializeApp: vi.fn(() => ({ name: "[DEFAULT]" })),
  getApps: vi.fn(() => [{ name: "[DEFAULT]" }]),
  cert: vi.fn((x: unknown) => x),
}));
vi.mock("firebase-admin/messaging", () => ({
  getMessaging: vi.fn(() => ({
    sendEachForMulticast: mockSendEachForMulticast,
  })),
}));
vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    pushSubscription: {
      deleteMany: mockDeleteMany,
    },
  },
}));

import { sendFcmMulticast, resetFirebaseAdminCacheForTests } from "@/lib/firebaseAdmin";

describe("Firebase FCM failure handling & invalid token pruning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFirebaseAdminCacheForTests();
  });

  it("removes expired/unregistered tokens from DB after failed multicast", async () => {
    mockSendEachForMulticast.mockResolvedValue({
      successCount: 1,
      failureCount: 2,
      responses: [
        { success: true },
        { success: false, error: { code: "messaging/registration-token-not-registered" } },
        { success: false, error: { code: "messaging/invalid-registration-token" } },
      ],
    });

    const res = await sendFcmMulticast(["tok-valid", "tok-expired", "tok-invalid"], {
      title: "Test",
      body: "Body",
    });

    expect(res.configured).toBe(true);
    expect(res.successCount).toBe(1);
    expect(res.failureCount).toBe(2);
    expect(mockDeleteMany).toHaveBeenCalledTimes(1);
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { token: { in: ["tok-expired", "tok-invalid"] } },
          { endpoint: { in: ["fcm:tok-expired", "fcm:tok-invalid"] } },
        ],
      },
    });
  });

  it("handles Firebase rate-limit / unavailable errors gracefully without crashing", async () => {
    mockSendEachForMulticast.mockRejectedValue(new Error("messaging/quota-exceeded: rate limit"));

    const res = await sendFcmMulticast(["tok-1"], {
      title: "Test",
      body: "Body",
    });

    expect(res.configured).toBe(true);
    expect(res.successCount).toBe(0);
    expect(res.failureCount).toBe(1);
    expect(res.error).toContain("quota-exceeded");
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });
});

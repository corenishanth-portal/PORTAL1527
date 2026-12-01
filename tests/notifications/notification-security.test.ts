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

vi.mock("@/lib/dispatcher", () => ({
  dispatchNotification: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    notification: {
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import { POST as pushSendPost } from "@/app/api/push/send/route";
import { POST as broadcastPost } from "@/app/api/messages/broadcast/route";
import { DELETE as notifDelete } from "@/app/api/notifications/[id]/route";
import { prisma } from "@/backend/db/prisma";
import { sendRateLimiter } from "@/lib/security/sendGuards";

describe("Section F: Send Rate Limits, CSRF/Origin, Input Bounds & Cross-User Delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendRateLimiter.resetAll?.();
    mockGetServerSession.mockResolvedValue({ user: { id: "admin-rate-1", role: "ADMIN" } });
    mockGetToken.mockResolvedValue(null);
  });

  it("blocks cross-site CSRF requests on /api/push/send and /api/messages/broadcast with 403", async () => {
    const req1 = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ title: "Hi", body: "World" }),
    });
    const res1 = await pushSendPost(req1);
    expect(res1.status).toBe(403);

    const req2 = new Request("http://localhost:3000/api/messages/broadcast", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
      },
      body: JSON.stringify({ content: "Hello" }),
    });
    const res2 = await broadcastPost(req2);
    expect(res2.status).toBe(403);
  });

  it("enforces title/body/url bounds on /api/push/send", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "admin-bounds-1", role: "ADMIN" } });
    const reqLongTitle = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      body: JSON.stringify({ title: "x".repeat(161), body: "Valid body" }),
    });
    expect((await pushSendPost(reqLongTitle)).status).toBe(400);

    const reqBadUrl = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      body: JSON.stringify({ title: "Valid", body: "Valid body", url: "https://evil.com/phish" }),
    });
    expect((await pushSendPost(reqBadUrl)).status).toBe(400);
  });

  it("rate-limits /api/push/send after 20 requests per minute with 429", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "rate-limit-tester-unique", role: "ADMIN" } });
    for (let i = 0; i < 20; i++) {
      const req = new Request("http://localhost:3000/api/push/send", {
        method: "POST",
        body: JSON.stringify({ title: "Test", body: "Message" }),
      });
      const res = await pushSendPost(req);
      expect(res.status).toBe(202);
    }

    const req21 = new Request("http://localhost:3000/api/push/send", {
      method: "POST",
      body: JSON.stringify({ title: "Test", body: "Message" }),
    });
    const res21 = await pushSendPost(req21);
    expect(res21.status).toBe(429);
    const json = await res21.json();
    expect(json.ok).toBe(false);
    expect(typeof json.requestId).toBe("string");
  });

  it("cross-user DELETE /api/notifications/[id] returns 403 and does not delete", async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: "user-A", role: "PARENT" } });
    (prisma.notification.findUnique as any).mockResolvedValueOnce({ id: "notif-B", userId: "user-B" });
    const req = new NextRequest("http://localhost:3000/api/notifications/notif-B", { method: "DELETE" });
    const res = await notifDelete(req, { params: Promise.resolve({ id: "notif-B" }) });
    expect(res.status).toBe(403);
    expect(prisma.notification.delete).not.toHaveBeenCalled();
  });
});

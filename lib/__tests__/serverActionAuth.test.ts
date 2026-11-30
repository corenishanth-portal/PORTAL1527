import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGetServerSession = vi.fn();
const mockValidateSession = vi.fn();
const mockRecordSessionActivity = vi.fn().mockResolvedValue(undefined);

vi.mock("next-auth/next", () => ({
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));

vi.mock("@/backend/auth/authOptions", () => ({
  getAuthOptions: () => ({}),
}));

vi.mock("@/backend/lib/session-manager", () => ({
  validateSession: (...args: unknown[]) => mockValidateSession(...args),
  recordSessionActivity: (...args: unknown[]) => mockRecordSessionActivity(...args),
}));

import { requireSessionRole } from "@/backend/auth/session-helper";

describe("requireSessionRole (Server Action RBAC Guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated callers", async () => {
    mockGetServerSession.mockResolvedValue(null);
    const res = await requireSessionRole(["ADMIN"]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Unauthorized/i);
  });

  it("rejects revoked sessions", async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: "u1", role: "ADMIN", sessionId: "s1" },
    });
    mockValidateSession.mockResolvedValue({ valid: false, reason: "REVOKED" });
    const res = await requireSessionRole(["ADMIN"]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Unauthorized/i);
  });

  it("rejects callers whose role is not in allowedRoles", async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: "u2", role: "TEACHER", sessionId: "s2" },
    });
    mockValidateSession.mockResolvedValue({ valid: true, session: { id: "s2" } });
    const res = await requireSessionRole(["ADMIN"]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Forbidden/i);
  });

  it("allows callers with an active session and matching role", async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: "u3", role: "ADMIN", sessionId: "s3" },
    });
    mockValidateSession.mockResolvedValue({ valid: true, session: { id: "s3" } });
    const res = await requireSessionRole(["ADMIN"]);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.user.id).toBe("u3");
  });
});

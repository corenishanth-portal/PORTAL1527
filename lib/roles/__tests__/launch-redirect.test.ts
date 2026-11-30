import { describe, expect, it } from "vitest";
import {
  getRoleDashboardPath,
  isUrlAllowedForRole,
  resolveLaunchRedirect,
  sanitizeNextPath,
} from "../../../shared/roles/roleRegistry";

describe("Role Registry & Launch Redirect Decision Engine", () => {
  it("maps every role to its canonical dashboard path", () => {
    expect(getRoleDashboardPath("ADMIN")).toBe("/dashboard/admin");
    expect(getRoleDashboardPath("SUPER_ADMIN")).toBe("/dashboard/admin");
    expect(getRoleDashboardPath("TEACHER")).toBe("/dashboard/teacher");
    expect(getRoleDashboardPath("PARENT")).toBe("/dashboard/parent");
    expect(getRoleDashboardPath("STAFF")).toBe("/staff/my-bus");
    expect(getRoleDashboardPath("NON_TEACHING_STAFF")).toBe("/staff/my-bus");
    expect(getRoleDashboardPath("STUDENT")).toBe("/dashboard");
    expect(getRoleDashboardPath("CUSTOM_LIBRARIAN")).toBe("/dashboard");
  });

  it("redirects authenticated users from /dashboard, /, and /login in a single hop", () => {
    expect(
      resolveLaunchRedirect({ pathname: "/dashboard", isAuthenticated: true, role: "ADMIN" })
    ).toEqual({ action: "redirect", destination: "/dashboard/admin", incrementLoop: true });

    expect(
      resolveLaunchRedirect({ pathname: "/", isAuthenticated: true, role: "TEACHER" })
    ).toEqual({ action: "redirect", destination: "/dashboard/teacher", incrementLoop: true });

    expect(
      resolveLaunchRedirect({ pathname: "/login", isAuthenticated: true, role: "PARENT" })
    ).toEqual({ action: "redirect", destination: "/dashboard/parent", incrementLoop: true });

    expect(
      resolveLaunchRedirect({ pathname: "/dashboard", isAuthenticated: true, role: "STAFF" })
    ).toEqual({ action: "redirect", destination: "/staff/my-bus", incrementLoop: true });

    // Student / custom role stays on /dashboard without redirecting
    expect(
      resolveLaunchRedirect({ pathname: "/dashboard", isAuthenticated: true, role: "STUDENT" })
    ).toEqual({ action: "next" });
  });

  it("redirects unauthenticated users on protected routes to /login with callbackUrl", () => {
    expect(
      resolveLaunchRedirect({ pathname: "/dashboard", isAuthenticated: false })
    ).toEqual({
      action: "redirect",
      destination: "/login?callbackUrl=%2Fdashboard",
      incrementLoop: true,
    });

    expect(
      resolveLaunchRedirect({ pathname: "/login", isAuthenticated: false })
    ).toEqual({ action: "next" });
  });

  it("enforces role boundaries and prevents cross-role access", () => {
    expect(isUrlAllowedForRole("/dashboard/admin", "PARENT")).toBe(false);
    expect(isUrlAllowedForRole("/dashboard/teacher", "PARENT")).toBe(false);
    expect(isUrlAllowedForRole("/dashboard/parent/report-cards", "PARENT")).toBe(true);

    expect(
      resolveLaunchRedirect({
        pathname: "/dashboard/admin",
        isAuthenticated: true,
        role: "PARENT",
      })
    ).toEqual({
      action: "redirect",
      destination: "/dashboard/parent",
      incrementLoop: true,
    });
  });

  it("sanitizes next/callbackUrl against open redirects", () => {
    expect(sanitizeNextPath("https://evil.com", "ADMIN")).toBeNull();
    expect(sanitizeNextPath("//evil.com/phish", "ADMIN")).toBeNull();
    expect(sanitizeNextPath("/dashboard/admin", "PARENT")).toBeNull();
    expect(sanitizeNextPath("/dashboard/parent/attendance", "PARENT")).toBe(
      "/dashboard/parent/attendance"
    );
  });

  it("handles revoked sessions and corrupt/missing role claims safely", () => {
    expect(
      resolveLaunchRedirect({
        pathname: "/dashboard/admin",
        isAuthenticated: true,
        isRevoked: true,
        revokedReason: "LOGIN_ELSEWHERE",
        role: "ADMIN",
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?reason=other-device",
      clearCookies: true,
      incrementLoop: true,
    });

    expect(
      resolveLaunchRedirect({
        pathname: "/dashboard",
        isAuthenticated: true,
        role: "invalid role!!",
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?reason=invalid-role",
      clearCookies: true,
      incrementLoop: true,
    });
  });

  it("breaks redirect loops once MAX_REDIRECT_HOPS (2) is reached", () => {
    expect(
      resolveLaunchRedirect({
        pathname: "/dashboard/admin",
        isAuthenticated: true,
        role: "ADMIN",
        loopCount: 2,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?reason=loop",
      clearCookies: true,
      incrementLoop: false,
    });

    expect(
      resolveLaunchRedirect({
        pathname: "/login",
        isAuthenticated: true,
        role: "ADMIN",
        loopCount: 2,
      })
    ).toEqual({
      action: "next",
      clearCookies: true,
    });
  });
});

